// Day plans (#268): estimates, the rest of the day, goal links, the
// suggestion, plan against actual, and what the model may see. Pure; the
// model is a scripted fake.
import assert from "node:assert/strict";
import { test } from "node:test";
import { dayPlanSchema, type Goal } from "@moosa/shared";
import {
	compose,
	dedupeYours,
	type StoredPlan,
} from "../../src/lib/days/compose";
import {
	type EventLike,
	estimateFor,
	historyFrom,
	percentile,
	restOfDay,
	titleLikeness,
	usualLunch,
	withoutNumbers,
} from "../../src/lib/days/estimate";
import {
	goalLinks,
	limitLeft,
	periodStart,
	pickSuggestion,
} from "../../src/lib/days/plan-rules";
import {
	conclusionFacts,
	conclusionFor,
	labelFor,
	planFacts,
	planWords,
} from "../../src/lib/days/words";
import type { WritingStore } from "../../src/lib/days/writings";
import type { StructuredClient } from "../../src/lib/llm-seam";
import type { RawTransaction } from "../../src/lib/review/load";

// December 2026 is UTC+1 in Budapest. Planning Tuesday 8 December; today is Monday 7.
const TODAY = "2026-12-07";
const DAY = "2026-12-08";
const at = (date: string, time: string) => new Date(`${date}T${time}:00+01:00`);

let n = 0;
const buy = (
	date: string,
	time: string,
	amount: number,
	extra: Partial<RawTransaction> = {},
): RawTransaction => ({
	id: `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`,
	amount: String(amount),
	currency: "HUF",
	merchantRaw: "SHOP",
	merchantName: null,
	category: "shopping",
	occurredAt: at(date, time),
	source: "bank",
	locationType: null,
	...extra,
});

let e = 0;
const event = (
	date: string,
	start: string,
	end: string,
	title: string,
	extra: Partial<EventLike> = {},
): EventLike => ({
	id: `10000000-0000-4000-8000-${String(++e).padStart(12, "0")}`,
	kind: "class",
	title,
	startsAt: at(date, start),
	endsAt: at(date, end),
	source: "calendar",
	...extra,
});

// Gym at 7:00 on four past Tuesdays; a shake at Gym Bar on two of them.
const gymDays = ["2026-11-10", "2026-11-17", "2026-11-24", "2026-12-01"];
// Dinner with friends on five past evenings at Bistro.
const dinnerDays = [
	"2026-11-12",
	"2026-11-19",
	"2026-11-26",
	"2026-12-03",
	"2026-12-05",
];
const dinnerSpend = [6000, 7000, 8000, 9000, 12000];

function history() {
	const events: EventLike[] = [
		...gymDays.map((d) => event(d, "07:00", "08:00", "Gym")),
		...dinnerDays.map((d) => event(d, "19:00", "21:00", "Dinner with friends")),
	];
	const transactions: RawTransaction[] = [
		buy(gymDays[1] as string, "08:30", 1500, {
			merchantRaw: "GYM BAR 0042",
			merchantName: "Gym Bar 0042",
			category: "fitness",
		}),
		buy(gymDays[3] as string, "08:45", 1500, {
			merchantRaw: "GYM BAR 0042",
			merchantName: "Gym Bar 0042",
			category: "fitness",
		}),
		...dinnerDays.map((d, i) =>
			buy(d, "20:30", dinnerSpend[i] as number, {
				merchantRaw: "BISTRO KFT",
				merchantName: "Bistro",
				category: "restaurant",
			}),
		),
		// Rent inside a dinner window: a fixed cost, never counted.
		buy(dinnerDays[0] as string, "19:30", 150000, { category: "rent" }),
		// Everyday spending outside any event (lunch on weekdays).
		...[
			"2026-11-30",
			"2026-12-01",
			"2026-12-02",
			"2026-12-03",
			"2026-12-04",
		].map((d) =>
			buy(d, "12:30", 2500, {
				merchantRaw: "WOLT",
				merchantName: "Wolt",
				category: "delivery",
			}),
		),
	];
	return { events, transactions };
}

test("percentile: linear between values", () => {
	assert.equal(percentile([0, 0, 1500, 1500], 0.25), 0);
	assert.equal(percentile([0, 0, 1500, 1500], 0.75), 1500);
	assert.equal(percentile([6000, 7000, 8000, 9000, 12000], 0.5), 8000);
	assert.equal(percentile([], 0.5), 0);
});

test("titles: accents and number words do not matter", () => {
	assert.equal(titleLikeness("Edzés", "edzes 2"), 1);
	assert.equal(titleLikeness("Dinner with Anna", "Dinner with friends"), 0.5);
	assert.equal(titleLikeness("Lecture", "Gym"), 0);
	assert.equal(withoutNumbers("SPAR 1234 BUDAPEST"), "SPAR BUDAPEST");
});

test("estimate: median, middle half, rounded to 100 Ft, fixed costs out", () => {
	const h = historyFrom(history());
	const dinner = estimateFor(h, {
		title: "Dinner with Friends",
		date: DAY,
		startMin: 19 * 60,
	});
	assert.equal(dinner.estimate.basis, 5);
	assert.deepEqual(dinner.estimate.usual, { amount: "8000", currency: "HUF" });
	assert.deepEqual(dinner.estimate.low, { amount: "7000", currency: "HUF" });
	assert.deepEqual(dinner.estimate.high, { amount: "9000", currency: "HUF" });
	// Bought there every time: not an "extra".
	assert.equal(dinner.estimate.extra, null);
	assert.equal(dinner.estimate.line, "Usually 7 000–9 000 Ft.");
});

test("estimate: a side purchase on half the times is the extra", () => {
	const h = historyFrom(history());
	const gym = estimateFor(h, { title: "gym", date: DAY, startMin: 7 * 60 });
	assert.equal(gym.estimate.basis, 4);
	// Totals 0, 1500, 0, 1500: median 750, about 800.
	assert.equal(gym.estimate.usual?.amount, "800");
	assert.equal(gym.estimate.low?.amount, "0");
	assert.equal(gym.estimate.high?.amount, "1500");
	assert.deepEqual(gym.estimate.extra, {
		label: "Gym Bar",
		chance: 0.5,
		amount: { amount: "1500", currency: "HUF" },
	});
	assert.match(gym.estimate.line, /50% of the time you buy at Gym Bar/);
});

test("estimate: fewer than 2 past times is no history, null amounts", () => {
	const h = historyFrom(history());
	const none = estimateFor(h, { title: "Dentist", date: DAY, startMin: 600 });
	assert.equal(none.estimate.basis, 0);
	assert.equal(none.estimate.usual, null);
	assert.equal(none.estimate.low, null);
	assert.match(none.estimate.line, /No history/);
	// Only past days count: the day itself and later are never evidence.
	const early = estimateFor(h, {
		title: "Gym",
		date: "2026-11-17",
		startMin: 420,
	});
	assert.equal(early.estimate.basis, 1);
	assert.equal(early.estimate.usual, null);
});

test("rest of the day: median spending outside event windows", () => {
	const h = historyFrom(history());
	// Ten days with spending: five with a 2 500 Ft lunch outside every
	// window, five with only gym or dinner spending (0 outside; the rent is
	// fixed). Median 1 250, about 1 300.
	assert.equal(restOfDay(h, DAY), 1300);
	assert.equal(usualLunch(h, DAY), 2500);
});

const limitFood: Goal = {
	id: "00000000-0000-4000-9000-000000000001",
	type: "limit",
	originalWords: "Max 20 000 Ft a week on eating out",
	subject: "eating out",
	cap: { amount: "20000", currency: "HUF" },
	period: "week",
};
const swapDelivery: Goal = {
	id: "00000000-0000-4000-9000-000000000002",
	type: "swap",
	originalWords: "Less delivery on busy days",
	situation: "busy days",
	avoid: "delivery",
	prefer: "cooking",
};

test("goal links: an item is linked when most of its spend falls in the goal", () => {
	const h = historyFrom(history());
	const dinner = estimateFor(h, {
		title: "Dinner with friends",
		date: DAY,
		startMin: 1140,
	});
	assert.deepEqual(goalLinks(dinner.matched, [limitFood, swapDelivery]), [
		limitFood.id,
	]);
	const gym = estimateFor(h, { title: "Gym", date: DAY, startMin: 420 });
	assert.deepEqual(goalLinks(gym.matched, [limitFood]), []);
});

test("limit left: the week from Monday, before the day", () => {
	assert.equal(periodStart("week", DAY), "2026-12-07");
	assert.equal(periodStart("month", DAY), "2026-12-01");
	assert.equal(periodStart("day", DAY), DAY);
	const h = historyFrom({
		events: [],
		transactions: [
			buy("2026-12-07", "13:00", 4000, { category: "restaurant" }),
			buy("2026-12-06", "13:00", 9000, { category: "restaurant" }), // last week
			buy(DAY, "13:00", 5000, { category: "restaurant" }), // the day itself
		],
	});
	assert.equal(limitLeft(limitFood as never, h, DAY), 16000);
});

function day(plan: StoredPlan | null = null, events: EventLike[] = []) {
	const hist = history();
	const all = [...hist.events, ...events];
	return compose({
		date: DAY,
		today: TODAY,
		h: historyFrom({ events: all, transactions: hist.transactions }),
		events: all,
		plan,
		goals: [limitFood, swapDelivery],
	});
}

test("plan: live items with estimates, goals, rest and total", () => {
	const c = day(null, [
		event(DAY, "07:00", "08:00", "Gym"),
		event(DAY, "19:00", "21:30", "Dinner with friends"),
		event(DAY, "10:00", "10:00", "Essay due", { kind: "deadline" }),
	]);
	const p = c.plan;
	assert.equal(p.when, "ahead");
	assert.equal(p.set, false);
	assert.deepEqual(
		p.items.map((i) => [i.title, i.expected.amount, i.id.startsWith("event:")]),
		[
			["Gym", "800", true],
			["Dinner with friends", "8000", true],
		],
	);
	assert.deepEqual(p.items[1]?.goalIds, [limitFood.id]);
	assert.equal(Number(p.expected.amount), 800 + 8000 + Number(p.rest.amount));
	assert.equal(p.goals[0]?.goalId, limitFood.id);
	assert.equal(p.goals[0]?.left?.amount, "20000");
	assert.equal(p.spent, null);
	// The suggestion: dinner at its low end, saves 1 000 Ft.
	assert.deepEqual(c.open?.action, {
		type: "lower",
		itemId: p.items[1]?.id,
		to: { amount: "7000", currency: "HUF" },
	});
	assert.equal(c.open?.saves.amount, "1000");
	dayPlanSchema.parse({
		...p,
		room: null,
		conclusion: null,
		told: [],
		suggestion: null,
	});
});

test("suggestion: nothing under 800 Ft, pack lunch on a busy day with a food goal", () => {
	const item = (low: number, expected: number) => ({
		id: "a",
		eventId: "e",
		title: "Dinner",
		startMin: 1140,
		endMin: 1260,
		source: "calendar" as const,
		estimate: {
			usual: { amount: String(expected), currency: "HUF" },
			low: { amount: String(low), currency: "HUF" },
			high: null,
			basis: 4,
			extra: null,
			line: "x",
		},
		expected: { amount: String(expected), currency: "HUF" },
		yours: false,
		goalIds: [limitFood.id],
		actual: null,
	});
	const base = {
		goals: [limitFood],
		bookedHours: 2,
		lunch: 2500,
		currency: "HUF",
	};
	assert.equal(pickSuggestion({ ...base, items: [item(7500, 8000)] }), null);
	assert.equal(
		pickSuggestion({ ...base, items: [item(6000, 8000)] })?.saves.amount,
		"2000",
	);
	const busy = pickSuggestion({ ...base, items: [], bookedHours: 6 });
	assert.deepEqual(busy?.action, {
		type: "add",
		title: "Pack lunch",
		amount: { amount: "0", currency: "HUF" },
	});
	assert.equal(busy?.saves.amount, "2500");
	assert.equal(
		pickSuggestion({ ...base, items: [], bookedHours: 6, lunch: 500 }),
		null,
	);
	assert.equal(
		pickSuggestion({ ...base, goals: [], items: [], bookedHours: 6 }),
		null,
	);
});

test("plan against actual on a past day; the user's figures count", () => {
	const hist = history();
	const ev = event("2026-12-05", "19:00", "21:00", "Dinner with friends");
	const dinnerRow = hist.events.find(
		(x) => x.startsAt.getTime() === ev.startsAt.getTime(),
	) as EventLike;
	const plan: StoredPlan = {
		id: "p",
		suggestion: null,
		intentions: ["Pack lunch"],
		rest: "1000",
		currency: "HUF",
		items: [
			{
				id: "i1",
				eventId: dinnerRow.id as string,
				title: "Dinner with friends",
				startMin: 1140,
				endMin: 1260,
				estimate: {
					usual: { amount: "7500", currency: "HUF" },
					low: null,
					high: null,
					basis: 4,
					extra: null,
					line: "x",
				},
				expected: "6000",
				active: true,
			},
			{
				id: "i2",
				eventId: null,
				title: "Cinema",
				startMin: null,
				endMin: null,
				estimate: {
					usual: null,
					low: null,
					high: null,
					basis: 0,
					extra: null,
					line: "x",
				},
				expected: "3000",
				active: false,
			},
		],
	};
	const c = compose({
		date: "2026-12-05",
		today: TODAY,
		h: historyFrom(hist),
		events: hist.events,
		plan,
		goals: [],
	});
	assert.equal(c.plan.when, "past");
	assert.equal(c.plan.set, true);
	assert.deepEqual(
		c.plan.items.map((i) => [
			i.title,
			i.expected.amount,
			i.yours,
			i.actual?.amount,
		]),
		[["Dinner with friends", "6000", true, "12000"]],
	);
	assert.equal(c.plan.expected.amount, "7000");
	assert.equal(c.plan.spent?.amount, "12000");
	assert.equal(c.open, null);
	assert.deepEqual(c.plan.intentions, ["Pack lunch"]);
});

test("an event added in Moosa and synced back from the phone shows once", () => {
	const mine = event(DAY, "18:00", "19:00", "Yoga", { source: "you" });
	const synced = event(DAY, "18:00", "19:00", "yoga", { source: "calendar" });
	const other = event(DAY, "18:00", "19:00", "Call", { source: "calendar" });
	assert.deepEqual(
		dedupeYours([synced, mine, other]).map((x) => x.id),
		[mine.id, other.id],
	);
});

test("labels: titles only with the calendar switch on", () => {
	const item = { title: "Therapy", eventId: "e", startMin: 1080, endMin: 1200 };
	assert.equal(labelFor(item, true), "Therapy");
	assert.equal(labelFor(item, false), "an evening event, 2 h");
	assert.equal(
		labelFor({ ...item, startMin: 540, endMin: 630 }, false),
		"a morning event, 1.5 h",
	);
	assert.equal(
		labelFor({ ...item, startMin: null, endMin: null }, false),
		"an all-day event",
	);
	assert.equal(
		labelFor({ ...item, eventId: null, startMin: null, endMin: null }, false),
		"a planned spend",
	);
});

const memory = (): WritingStore & { rows: Map<string, unknown> } => {
	const rows = new Map<string, { factsHash: string; payload: unknown }>();
	return {
		rows,
		get: async (u, k) => rows.get(`${u}|${k}`) ?? null,
		put: async (u, k, factsHash, payload) => {
			rows.set(`${u}|${k}`, { factsHash, payload });
		},
	} as never;
};

/** A scripted model that records what it was given. */
function scripted(reply: unknown) {
	const seen: Record<string, unknown>[] = [];
	const client = (async (opts: { input: Record<string, unknown> }) => {
		seen.push(opts.input);
		return reply;
	}) as unknown as StructuredClient;
	return { seen, seam: { client, isLive: () => true } };
}

const privateDay = () =>
	day(null, [
		event(DAY, "07:00", "08:00", "Gym"),
		event(DAY, "19:00", "21:00", "Dinner with friends"),
	]);

test("privacy: with both switches off the model sees no title or merchant", async () => {
	const c = privateDay();
	const off = { aiUsesCalendar: false, aiUsesPurchaseDetails: false };
	const facts = planFacts(c, off, new Map(), new Map());
	const fake = scripted({
		lines: ["Usually 0–1 500 Ft.", "x"],
		suggestion: null,
	});
	await planWords("u", DAY, facts, { store: memory(), seam: fake.seam });
	const sent = JSON.stringify(fake.seen);
	assert.ok(fake.seen.length === 1);
	assert.doesNotMatch(sent, /Gym|Dinner|friends|Bistro|Bar/);
	assert.match(sent, /a morning event, 1 h/);
	assert.match(sent, /fitness/);

	const on = { aiUsesCalendar: true, aiUsesPurchaseDetails: true };
	const fake2 = scripted({ lines: [], suggestion: null });
	await planWords("u", DAY, planFacts(c, on, new Map(), new Map()), {
		store: memory(),
		seam: fake2.seam,
	});
	const sent2 = JSON.stringify(fake2.seen);
	assert.match(sent2, /Dinner with friends/);
	// Merchant numbers never leave, even with the switch on.
	assert.match(sent2, /Gym Bar/);
	assert.doesNotMatch(sent2, /0042/);
});

test("model lines are kept per facts and guarded; bad numbers fall back", async () => {
	const c = privateDay();
	const on = { aiUsesCalendar: true, aiUsesPurchaseDetails: true };
	const facts = planFacts(c, on, new Map(), new Map());
	const store = memory();
	const fake = scripted({
		lines: [
			"Usually 0–1 500 Ft, and half the time a shake at Gym Bar, 1 500 Ft.",
			"Usually 99 999 Ft.",
		],
		suggestion: "You could plan 7 000 Ft for dinner and keep 1 000 Ft.",
	});
	const w = await planWords("u", DAY, facts, { store, seam: fake.seam });
	assert.match(w.lines[0] ?? "", /Gym Bar/);
	assert.equal(w.lines[1], null);
	assert.match(w.suggestion ?? "", /you could/i);
	// Asked once: the same facts read the kept words.
	await planWords("u", DAY, facts, { store, seam: fake.seam });
	assert.equal(fake.seen.length, 1);
});

test("conclusion: model-written only; null without the model", async () => {
	const hist = history();
	const c = compose({
		date: "2026-12-05",
		today: TODAY,
		h: historyFrom(hist),
		events: hist.events,
		plan: null,
		goals: [],
	});
	const off = { aiUsesCalendar: false, aiUsesPurchaseDetails: false };
	const facts = conclusionFacts(c, {
		usualDay: 2500,
		privacy: off,
		hidden: new Map(),
		purchases: [{ row: hist.transactions[6] as RawTransaction, amount: 12000 }],
		eventLabels: [
			{
				title: "Dinner with friends",
				eventId: "e",
				startMin: 1140,
				endMin: 1260,
			},
		],
		goalWords: new Map(),
	});
	assert.ok(facts);
	assert.doesNotMatch(JSON.stringify(facts), /Dinner|Bistro/);
	const noModel = await conclusionFor("u", "2026-12-05", facts, {
		store: memory(),
		seam: { isLive: () => false },
	});
	assert.equal(noModel, null);
	const fake = scripted({
		conclusion:
			"You spent 12 000 Ft against a usual 2 500 Ft. Worth it for friends.",
	});
	const text = await conclusionFor("u", "2026-12-05", facts, {
		store: memory(),
		seam: fake.seam,
	});
	assert.match(text ?? "", /12 000 Ft/);
	// No conclusion for a day ahead.
	assert.equal(
		conclusionFacts(privateDay(), {
			usualDay: null,
			privacy: off,
			hidden: new Map(),
			purchases: [],
			eventLabels: [],
			goalWords: new Map(),
		}),
		null,
	);
});

test("an answered suggestion: skipped is hidden, accepted shows as done", () => {
	const empty = (suggestion: StoredPlan["suggestion"]): StoredPlan => ({
		id: "p",
		suggestion,
		intentions: [],
		rest: null,
		currency: "HUF",
		items: [],
	});
	const core = {
		id: "add:pack_lunch",
		goalId: null,
		action: {
			type: "add" as const,
			title: "Pack lunch",
			amount: { amount: "0", currency: "HUF" },
		},
		saves: { amount: "2500", currency: "HUF" },
	};
	const skipped = day(
		empty({ id: core.id, answer: "skipped", core, text: "t" }),
	);
	assert.equal(skipped.plan.suggestion, null);
	assert.equal(skipped.open, null);
	const done = day(
		empty({
			id: core.id,
			answer: "accepted",
			core,
			text: "You could pack lunch.",
		}),
	);
	assert.equal(done.plan.suggestion?.answer, "accepted");
	assert.equal(done.open, null);
});
