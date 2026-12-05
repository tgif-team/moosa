// Hard-day purchases (#145, docs/SCORE.md "Hard-day purchases"): which
// purchases qualify, the decision (fake model, no-key fallback), the bands
// in the score and the ask set, the user's answer winning, the privacy
// switches and the stored decision serving both the GET and the fast path.
// No database: in-memory stores.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
	type Goal,
	type PrivacySettings,
	type PurchaseContextKind,
	todayResponseSchema,
} from "@moosa/shared";
import type { decide } from "../../src/lib/decide";
import type { StoredPattern } from "../../src/lib/patterns/store";
import {
	type AiDecisionStore,
	aiDecisions,
	storedDecisions,
} from "../../src/lib/review/ai-decide";
import {
	decideHardDays,
	type HardDayStore,
	hardDayCandidates,
	type StoredHardDay,
} from "../../src/lib/review/hard-day";
import {
	buildWindow,
	type RawEvent,
	type RawTransaction,
	type RawWindow,
	type ReviewWindow,
	scoreInputFor,
	timelineFor,
} from "../../src/lib/review/load";
import { settleState } from "../../src/lib/review/settle";
import { dayLoad } from "../../src/lib/score/day-load";
import {
	getThrough,
	hardDayKinds,
	type PastAnswer,
	ruleEstimate,
} from "../../src/lib/score/hard-day";
import {
	askSetFor,
	computeDailyReview,
	HARD_DAY_EXCUSE_AT,
	type ScoreInput,
} from "../../src/lib/score/index";
import { addDays, at } from "../score/helpers";

const ME = "user-hard-day";
const D = "2026-12-03"; // a Thursday
const BURGER = "Burger Barn Corvin";

let n = 0;
const uuid = () => `00000000-0000-4000-8145-${String(++n).padStart(12, "0")}`;

const fastFoodLimit: Goal = {
	id: "00000000-0000-4000-9145-000000000001",
	type: "limit",
	originalWords: "less fast food",
	subject: "fast food",
	cap: { amount: "2000", currency: "HUF" },
	period: "day",
};
const shoppingLimit: Goal = {
	id: "00000000-0000-4000-9145-000000000002",
	type: "limit",
	originalWords: "stop buying clothes",
	subject: "shopping",
	cap: { amount: "2000", currency: "HUF" },
	period: "day",
};

const ON: PrivacySettings = {
	aiUsesPurchaseDetails: true,
	aiUsesCalendar: true,
};

function tx(
	date: string,
	time: string,
	amount: number,
	category: string,
	merchant: string,
): RawTransaction {
	return {
		id: uuid(),
		amount: String(amount),
		currency: "HUF",
		merchantRaw: merchant.toUpperCase(),
		merchantName: merchant,
		category,
		occurredAt: new Date(at(date, time)),
		source: "seed",
		locationType: null,
	};
}

const isWeekday = (d: string) => {
	const wd = new Date(`${d}T00:00:00Z`).getUTCDay();
	return wd !== 0 && wd !== 6;
};

/**
 * A user's month before D: lectures every weekday from `start` to `end`,
 * groceries every day, a fast-food lunch on Mondays (so fast food has a
 * usual amount). On D the lecture runs to `endOnD`, and there is a
 * fast-food dinner at 19:30 (`dinner` HUF, against a 2 000 Ft daily cap).
 */
function userMonth(opts: {
	start: string;
	end: string;
	endOnD: string;
	/** Other days that end differently: date → "HH:MM". */
	ends?: Record<string, string>;
	dinner?: { amount: number; category: string; merchant: string };
	goals?: Goal[];
	contexts?: { transactionId: string; kind: PurchaseContextKind | null }[];
	extra?: RawTransaction[];
}) {
	const transactions: RawTransaction[] = [];
	const events: RawEvent[] = [];
	for (let d = addDays(D, -35); d <= D; d = addDays(d, 1)) {
		transactions.push(tx(d, "08:30", 3000, "groceries", "Spar"));
		if (d < D && new Date(`${d}T00:00:00Z`).getUTCDay() === 1)
			transactions.push(
				tx(d, "12:15", 2400, "fast_food", "Burger Barn Corvin"),
			);
		if (!isWeekday(d)) continue;
		events.push({
			id: uuid(),
			kind: "class",
			title: "Lecture",
			startsAt: new Date(at(d, opts.start)),
			endsAt: new Date(
				at(d, d === D ? opts.endOnD : (opts.ends?.[d] ?? opts.end)),
			),
		});
	}
	const dinner = opts.dinner ?? {
		amount: 2600,
		category: "fast_food",
		merchant: BURGER,
	};
	const target = tx(
		D,
		"19:30",
		dinner.amount,
		dinner.category,
		dinner.merchant,
	);
	transactions.push(target, ...(opts.extra ?? []));
	const raw: RawWindow = {
		transactions,
		events,
		workouts: [],
		goals: opts.goals ?? [fastFoodLimit],
		reflections: [],
		purchaseContexts: opts.contexts ?? [],
	};
	return { raw, target, w: buildWindow(raw, D, D) };
}

/** A light user: usually done by 13:00, on D booked until 19:00. */
const lightUser = (o: Partial<Parameters<typeof userMonth>[0]> = {}) =>
	userMonth({ start: "09:00", end: "13:00", endOnD: "19:00", ...o });

function memStore(seed: StoredHardDay[] = []) {
	const rows = new Map(seed.map((r) => [r.transactionId, r]));
	const writes: StoredHardDay[] = [];
	const store: HardDayStore = {
		async decisions() {
			return [...rows.values()];
		},
		async save(_userId, xs) {
			for (const r of xs) {
				writes.push(r);
				if (!rows.has(r.transactionId)) rows.set(r.transactionId, r);
			}
		},
	};
	return { store, rows, writes };
}

/** A fake decision model answering `p`, recording what it was shown. */
function fakeModel(p: number) {
	const seen: Record<string, unknown>[] = [];
	const fn = (async (opts: { state: unknown }) => {
		seen.push(opts.state as Record<string, unknown>);
		return { hardDay: { type: "noul", noul: p } };
	}) as unknown as typeof decide;
	return { fn, seen };
}

const emptyAiStore: AiDecisionStore = {
	goalDecisions: async () => [],
	saveGoalDecisions: async () => {},
	eventKinds: async () => [],
	saveEventKinds: async () => {},
};
const noAsk = async () => null;

const withDecisions = (
	w: ReviewWindow,
	rows: StoredHardDay[],
): ReviewWindow => ({
	...w,
	hardDays: new Map(
		rows.map((r) => [r.transactionId, { p: r.p, source: r.source }]),
	),
});

const decision = (
	transactionId: string,
	p: number,
	source: "model" | "fallback" = "model",
): StoredHardDay => ({
	transactionId,
	p,
	heaviness: 0.9,
	confidence: 1,
	source,
});

const conscious = (input: ScoreInput) =>
	computeDailyReview(input).contributors.find(
		(c) => c.key === "conscious_choices",
	);

test("which purchases qualify: get-through categories, never things you keep or big spends", () => {
	const base = { currency: "HUF", history: [2400, 2500, 2600], usualDay: 6000 };
	const ok = getThrough({ ...base, amount: 2600, category: "fast_food" });
	assert.equal(ok.ok, true);
	assert.equal(ok.ok && ok.kind, "quick food");
	assert.equal(ok.ok && ok.ratio, 1);
	for (const category of ["coffee", "delivery", "transport", "canteen"])
		assert.equal(
			getThrough({ ...base, amount: 2000, category }).ok,
			true,
			category,
		);
	for (const category of [
		"shopping",
		"entertainment",
		"restaurant",
		"bars",
		"groceries",
		"other",
	])
		assert.deepEqual(
			getThrough({ ...base, amount: 2000, category }),
			{ ok: false, why: "category" },
			category,
		);
	assert.deepEqual(getThrough({ ...base, category: null, amount: 100 }), {
		ok: false,
		why: "category",
	});
	// Big is against the user's own usual for the category (2× the median).
	assert.deepEqual(
		getThrough({ ...base, amount: 5100, category: "fast_food" }),
		{ ok: false, why: "big" },
	);
	assert.equal(
		getThrough({ ...base, amount: 4900, category: "fast_food" }).ok,
		true,
	);
	// Too few earlier purchases: the larger of 6 000 Ft and half the usual day.
	assert.equal(
		getThrough({ ...base, history: [], amount: 5900, category: "delivery" }).ok,
		true,
	);
	assert.deepEqual(
		getThrough({ ...base, history: [], amount: 6100, category: "delivery" }),
		{ ok: false, why: "big" },
	);
	assert.equal(
		getThrough({
			...base,
			history: [],
			usualDay: 20000,
			amount: 9000,
			category: "delivery",
		}).ok,
		true,
	);
});

test("a light user's unusual 19:00 day with a quick dinner is excused, with a reason naming the facts", async () => {
	const { w, target } = lightUser();
	const { store, writes } = memStore();
	const model = fakeModel(0.9);
	const hardDays = await decideHardDays(ME, w, ON, { store, decide: model.fn });
	assert.equal(model.seen.length, 1);
	assert.deepEqual(hardDays.get(target.id), { p: 0.9, source: "model" });
	assert.equal(writes.length, 1);
	assert.ok(writes[0].heaviness >= 0.75, `heaviness ${writes[0].heaviness}`);

	const w2 = { ...w, hardDays };
	const input = scoreInputFor(w2, D);
	const mark = input.hardDay?.[target.id];
	assert.equal(mark?.band, "excuse");
	const reason = mark?.band === "excuse" ? mark.reason : "";
	assert.match(
		reason,
		/Booked until 19:00, 6 hours later than you usually finish/,
	);

	// Half the cost, like a "Rough day" answer, and the reason line says why.
	const asRough = scoreInputFor(
		{ ...w, purchaseContext: new Map([[target.id, "rough_day"]]) },
		D,
	);
	assert.equal(conscious(input)?.value, conscious(asRough)?.value);
	const none = conscious(scoreInputFor(w, D));
	assert.ok((conscious(input)?.value ?? 0) > (none?.value ?? 0));
	assert.match(
		conscious(input)?.reason ?? "",
		/softened for a demanding day: Booked until 19:00, 6 hours later than you usually finish/,
	);

	// The timeline row carries the auto marker; the ask set has nothing to ask.
	const row = timelineFor(w2, input).find((x) => x.id === target.id);
	assert.deepEqual(row?.autoContext, {
		kind: "rough_day",
		by: "ai",
		source: "model",
		reason,
	});
	assert.deepEqual(askSetFor(input), []);
	assert.deepEqual(
		askSetFor(scoreInputFor(w, D)).map((a) => a.transactionId),
		[target.id],
	);
	const review = computeDailyReview(input);
	const body = {
		...review,
		timeline: timelineFor(w2, input),
		...settleState(w2, input, review, new Date("2026-12-03T20:00:00Z")),
	};
	assert.equal(todayResponseSchema.safeParse(body).success, true);
	assert.equal(body.provisional, false);
});

test("a user who always works late gets no excuse on their usual late day", async () => {
	const { w } = userMonth({ start: "10:00", end: "19:00", endOnD: "19:00" });
	const { store, writes } = memStore();
	const model = fakeModel(0.99);
	const hardDays = await decideHardDays(ME, w, ON, { store, decide: model.fn });
	assert.equal(model.seen.length, 0, "a usual day is never asked about");
	assert.equal(writes.length, 0);
	assert.equal(hardDays.size, 0);
	assert.equal(scoreInputFor({ ...w, hardDays }, D).hardDay, undefined);
});

/** A stored care pattern: fast food on long Thursdays, unless `over` says otherwise. */
function habitRow(over: {
	key?: string;
	category?: string;
	situation?: StoredPattern["data"]["situation"];
	verdict?: StoredPattern["verdict"];
	active?: boolean;
	care?: boolean;
}): StoredPattern {
	const category = over.category ?? "fast_food";
	const situation = over.situation ?? {
		kind: "long_weekday" as const,
		weekday: "thu" as const,
		timeOfDay: null,
		label: "long Thursdays",
	};
	return {
		id: uuid(),
		key: over.key ?? `long_weekday:thu:${category}`,
		active: over.active ?? true,
		verdict: over.verdict ?? "none",
		wording: null,
		data: {
			key: over.key ?? `long_weekday:thu:${category}`,
			situation,
			category,
			matched: 4,
			of: 5,
			typicalTime: "19:20",
			evidence: [],
			usualCost: { amount: "2600", currency: "HUF" },
			weeklyCost: { amount: "2000", currency: "HUF" },
			coveredDays: 42,
			...(over.care === false
				? {}
				: {
						care: {
							kind: "hard_day" as const,
							question: "Want a plan for those days?",
							option: {
								line: "You could pack something for those days.",
								source: "idea" as const,
								sourceNote: "A general idea, not a specific place.",
							},
						},
					}),
		},
	};
}

const patternsOf = (rows: StoredPattern[]) => ({ list: async () => rows });

test("the day's kind of hard day: long or deadline only on a day hard for this user", () => {
	const { w, raw } = lightUser();
	const load = (date: string, events = w.events) =>
		dayLoad({ date, events, timeZone: "Europe/Budapest" });
	// 13:00 → 19:00 on a Thursday: long for this user.
	assert.deepEqual([...hardDayKinds(load(D))], ["long"]);
	// A usual Thursday is not hard at all.
	assert.deepEqual([...hardDayKinds(load(addDays(D, -7)))], []);
	// The same 19:00 end for a user who always works late: usual, so not long.
	const late = userMonth({ start: "10:00", end: "19:00", endOnD: "19:00" });
	assert.deepEqual([...hardDayKinds(load(D, late.w.events))], []);
	// A deadline the next day on an otherwise usual day: a deadline day.
	const usual = addDays(D, -7);
	const withDeadline = [
		...raw.events,
		{
			id: uuid(),
			kind: "deadline" as const,
			title: "Essay due",
			startsAt: new Date(at(addDays(usual, 1), "23:59")),
			endsAt: new Date(at(addDays(usual, 1), "23:59")),
		},
	];
	assert.deepEqual([...hardDayKinds(load(usual, withDeadline))], ["deadline"]);
	// No calendar: nothing.
	assert.deepEqual([...hardDayKinds(null)], []);
});

test("a recurring hard-day habit is a pattern, not an excuse; 'Fine for me' lets the day explain it again", async () => {
	const { w, target } = lightUser();
	const decided = withDecisions(w, [decision(target.id, 0.95)]);
	const habit = habitRow({});
	const markOf = (habits: StoredPattern[]) =>
		scoreInputFor(
			{
				...decided,
				hardDayHabits: habits.map(({ data }) => ({
					category: data.category,
					situation: data.situation,
					care: data.care,
				})),
			},
			D,
		).hardDay?.[target.id];

	assert.equal(markOf([])?.band, "excuse");
	// Fast food on long Thursdays is a habit: no excuse, not even an ask.
	assert.equal(markOf([habit]), undefined);
	// Another category, another weekday, or a plain pattern: the day still explains it.
	assert.equal(markOf([habitRow({ category: "coffee" })])?.band, "excuse");
	assert.equal(
		markOf([
			habitRow({
				key: "long_weekday:wed:fast_food",
				situation: {
					kind: "long_weekday",
					weekday: "wed",
					timeOfDay: null,
					label: "long Wednesdays",
				},
			}),
		])?.band,
		"excuse",
	);
	assert.equal(
		markOf([
			habitRow({
				key: "deadline:fast_food",
				situation: {
					kind: "deadline",
					weekday: null,
					timeOfDay: null,
					label: "deadline days",
				},
			}),
		])?.band,
		"excuse",
		"a deadline habit does not cover a long day without a deadline",
	);
	assert.equal(markOf([habitRow({ care: false })])?.band, "excuse");
	// An ask is not made either.
	const asked = scoreInputFor(
		{
			...withDecisions(w, [decision(target.id, 0.5)]),
			hardDayHabits: [
				{
					category: "fast_food",
					situation: habit.data.situation,
					care: habit.data.care,
				},
			],
		},
		D,
	);
	assert.equal(asked.hardDay, undefined);

	// Through the loads: GET (aiDecisions) and the fast PUT path read the same habits.
	const both = async (rows: StoredPattern[]) => {
		const { store } = memStore([decision(target.id, 0.95)]);
		const patterns = patternsOf(rows);
		const full = {
			...w,
			...(await aiDecisions(ME, w, ON, {
				store: emptyAiStore,
				ask: noAsk,
				hardDay: { store, decide: fakeModel(0.95).fn },
				patterns,
			})),
		};
		const fast = {
			...w,
			...(await storedDecisions(ME, w, ON, emptyAiStore, store, patterns)),
		};
		const a = scoreInputFor(full, D);
		const b = scoreInputFor(fast, D);
		assert.deepEqual(b, a);
		assert.deepEqual(timelineFor(fast, b), timelineFor(full, a));
		return a.hardDay?.[target.id];
	};
	assert.equal(await both([habit]), undefined);
	// A habit no longer detected stops counting.
	assert.equal((await both([habitRow({ active: false })]))?.band, "excuse");
	// "Fine for me" on the category: the user's answer wins, the day explains it again.
	assert.equal((await both([habitRow({ verdict: "fine" })]))?.band, "excuse");
	assert.equal(
		(
			await both([
				habit,
				habitRow({
					key: "weekday:sat:fast_food",
					situation: {
						kind: "weekday",
						weekday: "sat",
						timeOfDay: null,
						label: "Saturdays",
					},
					care: false,
					verdict: "fine",
				}),
			])
		)?.band,
		"excuse",
		"'Fine for me' covers the whole category",
	);
});

test("clothes are never excused, however hard the day", async () => {
	const { w, target } = lightUser({
		dinner: { amount: 2600, category: "shopping", merchant: "Zara" },
		goals: [fastFoodLimit, shoppingLimit],
	});
	// It costs points (off-goal), so it is in the ask set, but it is never a candidate.
	assert.deepEqual(
		askSetFor(scoreInputFor(w, D)).map((a) => a.transactionId),
		[target.id],
	);
	assert.deepEqual(hardDayCandidates(w, new Set()), []);
	const model = fakeModel(0.99);
	const hardDays = await decideHardDays(ME, w, ON, {
		store: memStore().store,
		decide: model.fn,
	});
	assert.equal(model.seen.length, 0);
	assert.equal(hardDays.size, 0);
});

test("the middle band stays in the ask set with 'Rough day' suggested; low is normal", () => {
	const { w, target } = lightUser();
	const mid = scoreInputFor(withDecisions(w, [decision(target.id, 0.55)]), D);
	assert.deepEqual(mid.hardDay, { [target.id]: { band: "ask" } });
	const set = askSetFor(mid);
	assert.equal(set.length, 1);
	assert.equal(set[0].transactionId, target.id);
	assert.equal(set[0].suggest, "rough_day");
	// Unsure moves no points.
	assert.equal(conscious(mid)?.value, conscious(scoreInputFor(w, D))?.value);
	assert.equal(
		timelineFor(w, mid).find((x) => x.id === target.id)?.autoContext,
		undefined,
	);

	const low = scoreInputFor(withDecisions(w, [decision(target.id, 0.2)]), D);
	assert.equal(low.hardDay, undefined);
	assert.equal(askSetFor(low)[0].suggest, undefined);
	assert.deepEqual(low, scoreInputFor(w, D));
});

test("the middle band enters the ask set, which stays three in all ranked by cost", () => {
	// Three costlier off-goal purchases (fast food over the cap, late at night) and the unsure dinner.
	const late = [
		tx(D, "22:30", 2500, "fast_food", "Night Gyros"),
		tx(D, "23:00", 2600, "fast_food", "Night Gyros"),
		tx(D, "23:30", 2700, "fast_food", "Night Gyros"),
	];
	const { w, target } = lightUser({ extra: late });
	const input = scoreInputFor(withDecisions(w, [decision(target.id, 0.6)]), D);
	const set = askSetFor(input);
	assert.equal(set.length, 3);
	assert.ok(
		!set.some((a) => a.transactionId === target.id),
		"cut by cost, as #102 ranks",
	);
	// With the dinner excused instead, its slot is not taken: still the same three.
	const excused = scoreInputFor(
		withDecisions(w, [decision(target.id, 0.9)]),
		D,
	);
	assert.deepEqual(askSetFor(excused), set);
});

test("the user's own answer always wins over the AI", () => {
	const { w, target } = lightUser();
	const stored = [decision(target.id, 0.95)];
	for (const kind of ["impulse", "planned", "rough_day"] as const) {
		const answered = { ...w, purchaseContext: new Map([[target.id, kind]]) };
		const withAi = scoreInputFor(withDecisions(answered, stored), D);
		const without = scoreInputFor(answered, D);
		assert.deepEqual(
			computeDailyReview(withAi),
			computeDailyReview(without),
			kind,
		);
		assert.equal(
			timelineFor(answered, withAi).find((x) => x.id === target.id)
				?.autoContext,
			undefined,
		);
		// Answering never changes the ask set.
		assert.deepEqual(
			askSetFor(withAi),
			askSetFor(scoreInputFor(withDecisions(w, stored), D)),
		);
	}
	// "Just wanted it" keeps the full cost.
	const impulse = scoreInputFor(
		withDecisions(
			{ ...w, purchaseContext: new Map([[target.id, "impulse"]]) },
			stored,
		),
		D,
	);
	assert.equal(
		conscious(impulse)?.value,
		conscious(scoreInputFor(w, D))?.value,
	);
	// A note alone keeps Moosa's excuse.
	const note = scoreInputFor(
		withDecisions(
			{ ...w, purchaseContext: new Map([[target.id, null]]) },
			stored,
		),
		D,
	);
	assert.equal(note.hardDay?.[target.id]?.band, "excuse");
	assert.ok(
		(conscious(note)?.value ?? 0) >
			(conscious(scoreInputFor(w, D))?.value ?? 0),
	);
	// An answered purchase is not sent to the model at all.
	const answered = {
		...w,
		purchaseContext: new Map([[target.id, "impulse" as const]]),
	};
	assert.deepEqual(hardDayCandidates(answered, new Set()), []);
});

test("with the purchase-details switch off no merchant name goes to the model; with the calendar off nothing does", async () => {
	const { w } = lightUser();
	const off = fakeModel(0.9);
	await decideHardDays(
		ME,
		w,
		{ aiUsesPurchaseDetails: false, aiUsesCalendar: true },
		{ store: memStore().store, decide: off.fn },
	);
	assert.equal(off.seen.length, 1);
	const shown = JSON.stringify(off.seen[0]);
	assert.ok(!shown.includes("Burger"), shown);
	assert.ok(!shown.includes("BURGER"), shown);
	assert.ok(!shown.includes("Lecture"), "never event titles");
	assert.match(shown, /Booked until 19:00/);
	assert.match(shown, /quick food/);

	const on = fakeModel(0.9);
	await decideHardDays(ME, w, ON, { store: memStore().store, decide: on.fn });
	assert.equal((on.seen[0].purchase as { merchant?: string }).merchant, BURGER);
	assert.ok(!JSON.stringify(on.seen[0]).includes("Lecture"));

	const noCalendar = fakeModel(0.1);
	const { store, writes } = memStore();
	await decideHardDays(
		ME,
		w,
		{ aiUsesPurchaseDetails: true, aiUsesCalendar: false },
		{ store, decide: noCalendar.fn },
	);
	assert.equal(noCalendar.seen.length, 0);
	assert.equal(writes[0].source, "fallback");
});

test("past answers in similar situations go to the model as examples and steer the rule estimate", async () => {
	// Two weeks ago was a late Thursday too, and the user called its fast-food
	// dinner "Just wanted it". Last Thursday (a usual day) they said "Rough
	// day" about one: not a similar situation. A coffee: another category.
	const lateThursday = addDays(D, -14);
	const similar = tx(lateThursday, "19:40", 2500, "fast_food", BURGER);
	const usualDay = tx(addDays(D, -7), "12:40", 2500, "fast_food", BURGER);
	const coffee = tx(lateThursday, "18:00", 900, "coffee", "Espresso");
	const { w, target } = userMonth({
		start: "09:00",
		end: "13:00",
		endOnD: "19:00",
		ends: { [lateThursday]: "19:00" },
		extra: [similar, usualDay, coffee],
		contexts: [
			{ transactionId: similar.id, kind: "impulse" },
			{ transactionId: usualDay.id, kind: "rough_day" },
			{ transactionId: coffee.id, kind: "rough_day" },
		],
	});
	const model = fakeModel(0.3);
	await decideHardDays(ME, w, ON, {
		store: memStore().store,
		decide: model.fn,
	});
	const examples = model.seen[0].pastAnswersInSimilarSituations as {
		answer: string;
		category: string;
		timeOfDay: string;
	}[];
	assert.deepEqual(
		examples.map(({ answer, category, timeOfDay }) => ({
			answer,
			category,
			timeOfDay,
		})),
		[{ answer: "Just wanted it", category: "fast food", timeOfDay: "evening" }],
	);
	assert.ok(
		!JSON.stringify(examples).includes("Burger"),
		"no merchants in examples",
	);
	// Without the model, the same history pulls the estimate below "excuse".
	const warn = console.warn;
	console.warn = () => {};
	const key = process.env.DECISION_API_KEY;
	delete process.env.DECISION_API_KEY;
	try {
		const { store, writes } = memStore();
		await decideHardDays(ME, w, ON, { store });
		assert.equal(writes[0].transactionId, target.id);
		assert.ok(writes[0].p < HARD_DAY_EXCUSE_AT, `p ${writes[0].p}`);
		assert.ok(writes[0].p < writes[0].heaviness);
	} finally {
		console.warn = warn;
		if (key !== undefined) process.env.DECISION_API_KEY = key;
	}

	const past: PastAnswer[] = [
		{
			transactionId: "a",
			date: "2026-11-26",
			category: "fast_food",
			timeOfDay: "evening",
			heaviness: 0.8,
			kind: "impulse",
		},
		{
			transactionId: "b",
			date: "2026-11-19",
			category: "fast_food",
			timeOfDay: "evening",
			heaviness: 0.85,
			kind: "treat",
		},
	];
	assert.equal(ruleEstimate(0.9, []), 0.9);
	assert.equal(ruleEstimate(0.9, past), 0.45);
	assert.equal(
		ruleEstimate(
			0.5,
			past.map((a) => ({ ...a, kind: "rough_day" as const })),
		),
		0.75,
	);
});

test("the fallback: no key means the rule estimate decides, stored and labelled as a fallback", async () => {
	const key = process.env.DECISION_API_KEY;
	delete process.env.DECISION_API_KEY;
	const warn = console.warn;
	console.warn = () => {};
	try {
		const { w, target } = lightUser();
		const { store, writes } = memStore();
		const hardDays = await decideHardDays(ME, w, ON, { store });
		assert.equal(writes.length, 1);
		assert.equal(writes[0].source, "fallback");
		assert.equal(writes[0].p, ruleEstimate(writes[0].heaviness, []));
		assert.ok((hardDays.get(target.id)?.p ?? 0) >= HARD_DAY_EXCUSE_AT);
		const w2 = { ...w, hardDays };
		const input = scoreInputFor(w2, D);
		assert.equal(
			timelineFor(w2, input).find((x) => x.id === target.id)?.autoContext
				?.source,
			"fallback",
		);
		// Decided once: the next load asks nothing and keeps it.
		const again = fakeModel(0.01);
		const next = await decideHardDays(ME, w, ON, { store, decide: again.fn });
		assert.equal(again.seen.length, 0);
		assert.deepEqual(next, hardDays);
	} finally {
		console.warn = warn;
		if (key !== undefined) process.env.DECISION_API_KEY = key;
	}
});

test("no heaviness or low confidence: no excuse, nothing asked", async () => {
	// No calendar at all.
	const { raw } = lightUser();
	const bare = buildWindow({ ...raw, events: [] }, D, D);
	const model = fakeModel(0.99);
	await decideHardDays(ME, bare, ON, {
		store: memStore().store,
		decide: model.fn,
	});
	// A calendar only a week old: too few days to compare with.
	const recent = buildWindow(
		{
			...raw,
			events: raw.events.filter(
				(e) => e.startsAt >= new Date(at(addDays(D, -4), "00:00")),
			),
		},
		D,
		D,
	);
	await decideHardDays(ME, recent, ON, {
		store: memStore().store,
		decide: model.fn,
	});
	assert.equal(model.seen.length, 0);
});

test("the same stored decision serves the GET and the fast PUT path, and they are equal", async () => {
	const { w, target } = lightUser();
	const { store, writes } = memStore();
	const model = fakeModel(0.88);
	// GET /api/review: decides and stores.
	const full = {
		...w,
		...(await aiDecisions(ME, w, ON, {
			store: emptyAiStore,
			ask: noAsk,
			hardDay: { store, decide: model.fn },
		})),
	};
	assert.equal(writes.length, 1);
	// The fast path after an answer: stored only, nothing asked or written.
	const fast = {
		...w,
		...(await storedDecisions(ME, w, ON, emptyAiStore, store)),
	};
	assert.equal(model.seen.length, 1);
	assert.equal(writes.length, 1);
	const a = scoreInputFor(full, D);
	const b = scoreInputFor(fast, D);
	assert.deepEqual(b, a);
	assert.equal(a.hardDay?.[target.id]?.band, "excuse");
	const now = new Date("2026-12-03T20:00:00Z");
	const ra = computeDailyReview(a);
	const rb = computeDailyReview(b);
	assert.deepEqual(rb, ra);
	assert.deepEqual(
		settleState(fast, b, rb, now),
		settleState(full, a, ra, now),
	);
	assert.deepEqual(timelineFor(fast, b), timelineFor(full, a));
});
