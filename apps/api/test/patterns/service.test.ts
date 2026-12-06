import assert from "node:assert/strict";
import { test } from "node:test";
import {
	createGoalSchema,
	type Goal,
	patternDraftResponseSchema,
	patternGoalResponseSchema,
	patternsResponseSchema,
	patternVerdictResponseSchema,
	type Transaction,
} from "@moosa/shared";
import type { ExplainInput } from "../../src/lib/patterns/explain";
import {
	fingerprint,
	makePatternService,
	type PatternDeps,
	swapDraft,
} from "../../src/lib/patterns/service";
import { fineCategories, fineOutcomes } from "../../src/lib/patterns/store";
import type { Detection } from "../../src/lib/patterns/types";
import { emptyRaw, found, purchasesOf } from "./fixtures";
import { memoryStore } from "./memory-store";

const coffee = found({
	key: "gym_day:coffee",
	situation: {
		kind: "gym_day",
		weekday: null,
		timeOfDay: null,
		label: "gym days",
	},
	category: "coffee",
	weeklyCost: { amount: "900", currency: "HUF" },
});

function setup(over: Partial<PatternDeps> = {}) {
	const state = {
		detection: {
			patterns: [coffee, found()],
			learning: false,
		} as Detection,
		raw: emptyRaw(),
		now: new Date("2026-12-05T10:00:00Z"),
		runs: 0,
		asked: [] as ExplainInput[],
		answer: (i: ExplainInput): string | null =>
			`${i.matched} of your last ${i.of} ${i.situation} ended with ${i.category}.`,
		live: false,
		/** "Let the AI read your calendar" (#239). */
		calendar: true,
		/** Ids of purchases deleted since the detection. */
		deleted: new Set<string>(),
		bank: new Map<string, Transaction>(),
	};
	const store = memoryStore();
	// Goals typed elsewhere, then the ones saved from a pattern.
	const goals = (userId: string) => [
		...state.raw.goals,
		...store.goalsOf(userId),
	];
	const service = makePatternService({
		store,
		loadRaw: async (userId) => ({ ...state.raw, goals: goals(userId) }),
		goals: async (userId) => goals(userId),
		purchases: async (_userId, ids) =>
			ids.flatMap((id) =>
				state.deleted.has(id) ? [] : (state.bank.get(id) ?? []),
			),
		detect: () => {
			for (const t of purchasesOf(state.detection.patterns))
				state.bank.set(t.id, t);
			state.runs++;
			return state.detection;
		},
		explainer: {
			write: async (i) => {
				state.asked.push(i);
				return state.answer(i);
			},
			get isLive() {
				return state.live;
			},
		},
		now: () => state.now,
		aiUsesCalendar: async () => state.calendar,
		...over,
	});
	/** Makes the stored result stale. */
	const change = (patterns: Detection["patterns"]) => {
		state.detection = { patterns, learning: false };
		state.raw = {
			...state.raw,
			workouts: [...state.raw.workouts, { startedAt: new Date(state.runs) }],
		};
	};
	return { state, store, service, change };
}

test("detects once while nothing changed, and lists by weekly cost", async () => {
	const { state, service } = setup();
	const first = await service.list("a");
	const second = await service.list("a");
	assert.equal(state.runs, 1);
	assert.deepEqual(second, first);
	assert.deepEqual(patternsResponseSchema.parse(first), first);
	assert.deepEqual(
		first.patterns.map((p) => p.category),
		["fast_food", "coffee"],
	);
	assert.equal(first.patterns[0]?.verdict, "none");
	assert.ok(!("key" in (first.patterns[0] as object)));
});

test("a new day or new data makes the result stale; row order does not", async () => {
	const { state, service, change } = setup();
	await service.list("a");
	state.now = new Date("2026-12-06T10:00:00Z");
	await service.list("a");
	assert.equal(state.runs, 2);
	change(state.detection.patterns);
	await service.list("a");
	assert.equal(state.runs, 3);
	const one = { startedAt: new Date(1) };
	const two = { startedAt: new Date(2) };
	assert.equal(
		fingerprint({ ...emptyRaw(), workouts: [one, two] }, "2026-12-05"),
		fingerprint({ ...emptyRaw(), workouts: [two, one] }, "2026-12-05"),
	);
});

test("the fingerprint ignores the saving window, which is not a list", () => {
	const print = fingerprint(emptyRaw(), "2026-12-05");
	assert.equal(
		fingerprint({ ...emptyRaw(), saving: null }, "2026-12-05"),
		print,
	);
	assert.equal(
		fingerprint(
			{
				...emptyRaw(),
				saving: { moves: [], goalOf: new Map(), startOf: new Map() },
			},
			"2026-12-05",
		),
		print,
	);
});

test("an empty, learning result", async () => {
	const { state, service } = setup();
	state.detection = { patterns: [], learning: true };
	assert.deepEqual(await service.list("a"), { patterns: [], learning: true });
	assert.deepEqual(await service.list("a"), { patterns: [], learning: true });
});

test("ids and verdicts survive re-runs and disappearing", async () => {
	const { service, change, store } = setup();
	const [fast, cup] = (await service.list("a")).patterns;
	assert.ok(fast && cup);
	await service.saveGoal("a", fast.id, {
		verdict: "yes",
		goal: swapDraft(fast),
	});
	await service.verdict("a", cup.id, "fine");

	change([]);
	assert.deepEqual((await service.list("a")).patterns, []);
	assert.ok((await store.list("a")).every((r) => r.data.evidence.length === 0));
	assert.deepEqual(
		(await fineOutcomes("a", store)).map((f) => [f.key, f.category]),
		[["gym_day:coffee", "coffee"]],
	);

	change([found({ matched: 5, of: 6 }), coffee]);
	const back = (await service.list("a")).patterns;
	assert.deepEqual(
		back.map((p) => [p.id, p.verdict, p.matched]),
		[[fast.id, "yes", 5]],
	);
});

test("a draft saves nothing; the answer is kept when its goal is saved", async () => {
	const { service, store } = setup();
	const id = (await service.list("a")).patterns[0]?.id as string;
	const drafted = await service.draft("a", id);
	assert.ok(drafted);
	patternDraftResponseSchema.parse(drafted);
	assert.deepEqual(drafted.draft, {
		type: "swap",
		originalWords: "On Tuesdays, I'd like to choose groceries over fast food.",
		situation: "Tuesdays",
		// In words, not the key: people read it on the Goals tab.
		avoid: "fast food",
		prefer: "groceries",
	});
	// Closing the editor without saving leaves the question open.
	assert.equal(drafted.pattern.verdict, "none");
	assert.equal((await service.list("a")).patterns[0]?.verdict, "none");
	assert.deepEqual(store.goalsOf("a"), []);

	const saved = await service.saveGoal("a", id, {
		verdict: "tweak",
		goal: drafted.draft,
	});
	assert.ok(saved);
	patternGoalResponseSchema.parse(saved);
	assert.equal(saved.pattern.verdict, "tweak");
	assert.equal(saved.pattern.coveredByGoalId, saved.goal.id);
	assert.deepEqual(store.goalsOf("a"), [saved.goal]);
	const listed = (await service.list("a")).patterns[0];
	assert.equal(listed?.coveredByGoalId, saved.goal.id);

	// Someone else's pattern: no goal, no answer.
	assert.equal(
		await service.saveGoal("b", id, { verdict: "yes", goal: drafted.draft }),
		null,
	);
	assert.deepEqual(store.goalsOf("b"), []);
	assert.equal(await service.draft("b", id), null);
});

test("fine sets the category aside, and none takes it back", async () => {
	const { service } = setup();
	const id = (await service.list("a")).patterns[0]?.id as string;
	const fine = await service.verdict("a", id, "fine");
	assert.ok(fine);
	patternVerdictResponseSchema.parse(fine);
	assert.equal(fine.pattern.verdict, "fine");
	assert.deepEqual(
		(await service.list("a")).patterns.map((p) => p.category),
		["coffee"],
	);
	const undone = await service.verdict("a", id, "none");
	assert.equal(undone?.pattern.verdict, "none");
	assert.deepEqual(
		(await service.list("a")).patterns.map((p) => [p.category, p.verdict]),
		[
			["fast_food", "none"],
			["coffee", "none"],
		],
	);
});

test("a goal covers a pattern the way the score reads its words", async () => {
	const { state, service } = setup();
	const covered = async (...goals: Goal[]) => {
		state.raw = { ...state.raw, goals };
		return Object.fromEntries(
			(await service.list("a")).patterns.map((p) => [
				p.category,
				p.coveredByGoalId,
			]),
		);
	};
	const goal = (n: number, words: Partial<Goal>): Goal =>
		({
			id: `00000000-0000-4000-9000-${String(n).padStart(12, "0")}`,
			type: "limit",
			originalWords: "x",
			subject: "x",
			cap: { amount: "5000", currency: "HUF" },
			period: "week",
			...words,
		}) as Goal;
	const junk = goal(1, { subject: "junk food" });
	const kfc = goal(2, {
		type: "swap",
		situation: "any day",
		avoid: "KFC",
		prefer: "groceries",
	} as Partial<Goal>);
	const cafe = goal(3, { subject: "Starbucks" });
	const groceries = goal(4, {
		type: "swap",
		situation: "any day",
		avoid: "delivery",
		prefer: "coffee",
	} as Partial<Goal>);
	const trip = goal(5, {
		type: "save_toward",
		target: { amount: "100000", currency: "HUF" },
		by: "2027-03-01",
	} as Partial<Goal>);

	assert.deepEqual(await covered(), { fast_food: null, coffee: null });
	// Synonyms and brands, as the score matches them.
	assert.deepEqual(await covered(junk), { fast_food: junk.id, coffee: null });
	assert.deepEqual(await covered(kfc, cafe), {
		fast_food: kfc.id,
		coffee: cafe.id,
	});
	// A swap's "prefer" side and a savings goal cover nothing.
	assert.deepEqual(await covered(groceries, trip), {
		fast_food: null,
		coffee: null,
	});
	// The first goal that covers it wins.
	assert.deepEqual(await covered(kfc, junk), {
		fast_food: kfc.id,
		coffee: null,
	});
});

test("a goal on a merchant covers a pattern whose purchases are all there", async () => {
	const { change, state, service } = setup();
	const canteen = found({ key: "weekday:tue:canteen", category: "canteen" });
	change([canteen]);
	for (const e of canteen.evidence)
		for (const t of e.transactions) t.merchantName = "McDonald's";
	state.raw = {
		...state.raw,
		goals: [
			{
				id: "00000000-0000-4000-9000-000000000001",
				type: "limit",
				originalWords: "less fast food",
				subject: "fast food",
				cap: { amount: "5000", currency: "HUF" },
				period: "week",
			},
		],
	};
	assert.equal(
		(await service.list("a")).patterns[0]?.coveredByGoalId,
		"00000000-0000-4000-9000-000000000001",
	);
});

test("drafts read as plain sentences", () => {
	const draft = (kind: "time_of_day" | "gym_day", label: string) =>
		createGoalSchema.parse(
			swapDraft({
				situation: { kind, weekday: null, timeOfDay: null, label },
				category: "online_games",
			}),
		);
	assert.equal(
		draft("time_of_day", "nights").originalWords,
		"At night, I'd like to choose something I planned ahead over online games.",
	);
	assert.match(
		draft("time_of_day", "evenings").originalWords,
		/^In the evenings,/,
	);
	assert.match(draft("gym_day", "gym days").originalWords, /^On gym days,/);
});

test("someone else's pattern is not found and stays untouched", async () => {
	const { service } = setup();
	const id = (await service.list("a")).patterns[0]?.id as string;
	assert.equal(await service.verdict("b", id, "fine"), null);
	assert.equal((await service.list("a")).patterns[0]?.verdict, "none");
});

test("model wording is cached until the numbers change", async () => {
	const { state, service, change } = setup();
	state.live = true;
	const first = await service.list("a");
	assert.equal(
		first.patterns[0]?.sentence,
		"4 of your last 5 long Tuesdays ended with fast food.",
	);
	assert.equal(state.asked.length, 2);
	assert.doesNotMatch(JSON.stringify(state.asked), /secret/i);

	state.now = new Date("2026-12-06T10:00:00Z");
	assert.deepEqual(await service.list("a"), first);
	assert.equal(state.asked.length, 2);
	const id = first.patterns[0]?.id as string;
	assert.equal(
		(await service.draft("a", id))?.pattern.sentence,
		first.patterns[0]?.sentence,
	);

	change([found({ matched: 5, of: 6 }), coffee]);
	const next = await service.list("a");
	assert.equal(state.asked.length, 3);
	assert.match(next.patterns[0]?.sentence as string, /^5 of your last 6/);
});

test("with the calendar switch off, a calendar pattern keeps the rule's words (#239)", async () => {
	const { state, service } = setup();
	state.live = true;
	state.calendar = false;
	const listed = await service.list("a");
	// Only the coffee pattern, which reads no calendar, is asked about.
	assert.equal(state.asked.length, 1);
	assert.doesNotMatch(JSON.stringify(state.asked), /Tuesdays/);
	assert.match(
		listed.patterns.find((p) => p.situation.kind === "long_weekday")
			?.sentence as string,
		/included fast food/,
	);
});

test("a refused answer falls back to the rules and is not re-asked at once", async () => {
	const { state, service } = setup();
	state.live = true;
	state.answer = () => "Because you were tired.";
	const first = await service.list("a");
	assert.match(first.patterns[0]?.sentence as string, /included fast food/);
	await service.list("a");
	assert.equal(state.asked.length, 2);
	state.now = new Date("2026-12-05T11:00:00Z");
	await service.list("a");
	assert.equal(state.asked.length, 4);
});

test("a model that throws or hangs cannot fail or stall the list", async () => {
	for (const write of [
		() => Promise.reject(new Error("down")),
		() => new Promise<string | null>(() => {}),
	]) {
		const { service } = setup({
			explainer: { write, isLive: true },
			budgetMs: 20,
		});
		const started = Date.now();
		const { patterns } = await service.list("a");
		assert.ok(Date.now() - started < 1000);
		assert.equal(patterns.length, 2);
		assert.match(patterns[0]?.sentence as string, /included fast food/);
	}
});

test("two loads at once ask the model once per pattern", async () => {
	let calls = 0;
	const { service } = setup({
		explainer: {
			write: async () => {
				calls++;
				await new Promise((r) => setTimeout(r, 20));
				return null;
			},
			isLive: true,
		},
	});
	await Promise.all([service.list("a"), service.list("a")]);
	assert.equal(calls, 2);
});

test("fine covers the category in the score, whatever situation finds it next", async () => {
	const { service, change, store } = setup();
	const id = (await service.list("a")).patterns[0]?.id as string;
	await service.verdict("a", id, "fine");

	// The same purchases, now explained by another situation.
	change([
		found({
			key: "deadline:fast_food",
			situation: {
				kind: "deadline",
				weekday: null,
				timeOfDay: null,
				label: "deadline days",
			},
		}),
		coffee,
	]);
	// Only the answered pattern is hidden; the new one of the same category
	// stays (#197).
	assert.deepEqual(
		(await service.list("a")).patterns.map((p) => [p.category, p.verdict]),
		[
			["fast_food", "none"],
			["coffee", "none"],
		],
	);
	assert.deepEqual((await fineOutcomes("a", store)).map((f) => f.key).sort(), [
		"deadline:fast_food",
		"long_weekday:tue:fast_food",
	]);
	assert.deepEqual([...(await fineCategories("a", store))], ["fast_food"]);
});

test("nothing stored is a copy of a purchase", async () => {
	const { service, store } = setup();
	const { patterns } = await service.list("a");
	const stored = JSON.stringify(await store.list("a"));
	assert.doesNotMatch(stored, /secret|merchant|3900.*occurredAt/i);
	const first = patterns[0]?.evidence[0]?.transactions[0];
	assert.equal(first?.merchantRaw, "SECRET BANK STRING 4411");
	assert.ok(stored.includes(first.id));
});

test("deleted purchases are dropped and the counts taken again", async () => {
	const { state, service } = setup();
	const before = (await service.list("a")).patterns[0];
	assert.ok(before);
	const [gone] = before.evidence[0]?.transactions ?? [];
	assert.ok(gone);
	state.deleted.add(gone.id);

	const after = (await service.list("a")).patterns[0];
	assert.equal(after?.matched, 3);
	assert.equal(after?.of, 5);
	assert.equal(after?.evidence.length, 3);
	// 3 × 3900 Ft over 6 weeks.
	assert.deepEqual(after?.weeklyCost, { amount: "1950", currency: "HUF" });
	assert.match(after?.sentence ?? "", /^3 of your last 5/);
});

test("counts taken again never add two currencies together", async () => {
	const { state, service, change } = setup();
	const fast = found();
	const [day] = fast.evidence;
	const first = day?.transactions[0];
	assert.ok(day && first);
	day.transactions.push({
		...first,
		id: "00000000-0000-4000-8000-000000000999",
		money: { amount: "12.5", currency: "EUR" },
	});
	change([fast]);
	await service.list("a");
	state.deleted.add(fast.evidence[1]?.transactions[0]?.id as string);
	const after = (await service.list("a")).patterns[0];
	// 3 × 3900 Ft over 6 weeks; the euros are not added in as forints.
	assert.deepEqual(after?.weeklyCost, { amount: "1950", currency: "HUF" });
	assert.deepEqual(after?.usualCost, { amount: "3900", currency: "HUF" });
});

test("a pattern that no longer meets the rule is not listed", async () => {
	const { state, service } = setup();
	const [fast] = (await service.list("a")).patterns;
	assert.ok(fast);
	for (const e of fast.evidence.slice(0, 2))
		for (const t of e.transactions) state.deleted.add(t.id);

	assert.deepEqual(
		(await service.list("a")).patterns.map((p) => p.category),
		["coffee"],
	);
	// A verdict from a screen still showing it is kept, with no stale purchase.
	const fine = await service.verdict("a", fast.id, "fine");
	assert.equal(fine?.pattern.verdict, "fine");
	assert.equal(fine?.pattern.evidence.length, 2);
});

test("a verdict on a row that no longer makes a wire pattern saves nothing", async () => {
	const { service, store, change } = setup();
	// matched below 3 is not a valid wire pattern (patternSchema).
	change([found({ matched: 2 })]);
	await service.list("a");
	const [row] = await store.list("a");
	assert.ok(row);
	let saved = 0;
	const setVerdict = store.setVerdict.bind(store);
	store.setVerdict = async (...args) => {
		saved++;
		return setVerdict(...args);
	};
	assert.equal(await service.verdict("a", row.id, "fine"), null);
	assert.equal(saved, 0);
	assert.equal((await store.list("a"))[0]?.verdict, "none");
});

test("fine hides only the answered pattern, not the rest of its category", async () => {
	const { service, change } = setup();
	const deadline = found({
		key: "deadline:fast_food",
		situation: {
			kind: "deadline",
			weekday: null,
			timeOfDay: null,
			label: "deadline days",
		},
	});
	change([found(), deadline, coffee]);
	const all = (await service.list("a")).patterns;
	const first = all.find(
		(p) => p.situation.kind !== "deadline" && p.category === "fast_food",
	);
	assert.ok(first);
	await service.verdict("a", first.id, "fine");
	const left = (await service.list("a")).patterns;
	assert.ok(!left.some((p) => p.id === first.id));
	assert.ok(
		left.some(
			(p) => p.category === "fast_food" && p.situation.kind === "deadline",
		),
	);
	assert.ok(left.some((p) => p.category === "coffee"));
});

/** The default fixture's four long Tuesdays, with a miss on 17 November. */
const skippedOnce = () => {
	const evidence = found().evidence.filter((e) => e.date !== "2026-11-17");
	return found({
		matched: 3,
		of: 4,
		evidence,
		occasions: [
			{ date: "2026-11-10", happened: true },
			{ date: "2026-11-17", happened: false },
			{ date: "2026-11-24", happened: true },
			{ date: "2026-12-01", happened: true },
		],
	});
};

test("occasions (#204): every case day reaches the app, oldest first", async () => {
	const { service, change } = setup();
	const pattern = skippedOnce();
	change([pattern]);
	const [listed] = (await service.list("a")).patterns;
	assert.deepEqual(listed?.occasions, pattern.occasions);
	assert.ok(
		patternsResponseSchema.safeParse({ patterns: [listed], learning: false })
			.success,
	);
});

test("occasions (#204): a row stored before them still lists, without them", async () => {
	const { service, change } = setup();
	const { occasions: _, ...old } = found();
	change([old as Detection["patterns"][number]]);
	const [listed] = (await service.list("a")).patterns;
	assert.ok(listed);
	assert.equal(listed.occasions, undefined);
	assert.equal(listed.matched, 4);
});

test("occasions (#204): a deleted purchase's day no longer counts as happened", async () => {
	const { state, service, change } = setup();
	const pattern = found({ of: 5 });
	change([pattern]);
	await service.list("a");
	const gone = pattern.evidence[0];
	assert.ok(gone);
	for (const t of gone.transactions) state.deleted.add(t.id);
	const [after] = (await service.list("a")).patterns;
	assert.equal(after?.matched, 3);
	assert.deepEqual(
		after?.occasions?.filter((o) => o.happened).map((o) => o.date),
		after?.evidence.map((e) => e.date).reverse(),
	);
	assert.equal(
		after?.occasions?.find((o) => o.date === gone.date)?.happened,
		false,
	);
	assert.equal(after?.occasions?.length, 5);
});

test("occasions (#204): a pattern that is gone keeps neither purchases nor days", async () => {
	const { service, change } = setup();
	const [first] = (await service.list("a")).patterns;
	assert.ok(first?.occasions?.length);
	change([]);
	await service.list("a");
	const fine = await service.verdict("a", first.id, "fine");
	assert.equal(fine?.pattern.evidence.length, 0);
	assert.equal(fine?.pattern.occasions, undefined);
});
