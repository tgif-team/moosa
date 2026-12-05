import assert from "node:assert/strict";
import { test } from "node:test";
import {
	createGoalSchema,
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
		/** Ids of purchases deleted since the detection. */
		deleted: new Set<string>(),
		bank: new Map<string, Transaction>(),
	};
	const store = memoryStore();
	const service = makePatternService({
		store,
		loadRaw: async () => state.raw,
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
	await service.verdict("a", fast.id, "yes");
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

test("yes and tweak draft a valid Swap goal; fine drafts nothing", async () => {
	const { service } = setup();
	const id = (await service.list("a")).patterns[0]?.id as string;
	for (const verdict of ["yes", "tweak"] as const) {
		const result = await service.verdict("a", id, verdict);
		assert.ok(result);
		patternVerdictResponseSchema.parse(result);
		assert.equal(result.pattern.verdict, verdict);
		assert.deepEqual(result.draft, {
			type: "swap",
			originalWords:
				"On Tuesdays, I'd like to choose groceries over fast food.",
			situation: "Tuesdays",
			avoid: "fast_food",
			prefer: "groceries",
		});
	}
	const fine = await service.verdict("a", id, "fine");
	assert.equal(fine?.draft, null);
	assert.equal(fine?.pattern.verdict, "fine");
	assert.deepEqual(
		(await service.list("a")).patterns.map((p) => p.category),
		["coffee"],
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
		(await service.verdict("a", id, "tweak"))?.pattern.sentence,
		first.patterns[0]?.sentence,
	);

	change([found({ matched: 5, of: 6 }), coffee]);
	const next = await service.list("a");
	assert.equal(state.asked.length, 3);
	assert.match(next.patterns[0]?.sentence as string, /^5 of your last 6/);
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

test("fine covers the category, whatever situation finds it next", async () => {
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
	assert.deepEqual(
		(await service.list("a")).patterns.map((p) => p.category),
		["coffee"],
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
