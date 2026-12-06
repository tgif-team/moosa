import assert from "node:assert/strict";
import { describe, it, test } from "node:test";
import type { Goal, Pattern } from "@moosa/shared";
import type { Place } from "../../src/lib/moosa/alternatives";
import { fittingNearby } from "../../src/lib/moosa/osm";
import {
	conflictingGoal,
	goalShort,
	type PlanChoice,
	type PlanInput,
	type PlanPurchase,
	placesFor,
	planNudges,
	usualName,
} from "../../src/lib/moosa/plan";

const huf = (amount: string) => ({ amount, currency: "HUF" });
const PID = "00000000-0000-4000-8000-0000000000a1";

const pattern = (over: Partial<Pattern> = {}): Pattern => ({
	id: PID,
	situation: {
		kind: "long_weekday",
		weekday: "tue",
		timeOfDay: "evening",
		label: "long Tuesdays",
	},
	category: "fast_food",
	matched: 5,
	of: 6,
	typicalTime: "17:24",
	usualCost: huf("3350"),
	weeklyCost: huf("3350"),
	evidence: [],
	occasions: [
		{ date: "2026-10-27", happened: true },
		{ date: "2026-11-03", happened: true },
		{ date: "2026-11-10", happened: false },
		{ date: "2026-11-17", happened: true },
		{ date: "2026-11-24", happened: true },
		{ date: "2026-12-01", happened: true },
	],
	sentence: "On long Tuesdays you often get fast food.",
	verdict: "none",
	coveredByGoalId: null,
	uses: [],
	shop: "Burger King",
	streak: 3,
	window: { weekday: "tue", time: "17:24" },
	...over,
});

const japan = {
	id: "00000000-0000-4000-8000-0000000000b1",
	type: "save_toward",
	originalWords: "Japan trip next summer",
	target: huf("300000"),
	by: "2027-07-01",
} as Goal;
const delivery = {
	id: "00000000-0000-4000-8000-0000000000b2",
	type: "limit",
	originalWords: "spend less on delivery",
	subject: "delivery",
	cap: huf("10000"),
	period: "week",
} as Goal;

/** Budapest wall time in December (UTC+1). */
const at = (day: number, time: string) =>
	new Date(`2026-12-${String(day).padStart(2, "0")}T${time}:00+01:00`);

const SUNDAY = at(6, "10:00");
const TUESDAY = at(8, "10:00");

const input = (over: Partial<PlanInput> = {}): PlanInput => ({
	now: SUNDAY,
	patterns: [pattern()],
	goals: [japan, delivery],
	today: [],
	choices: [],
	events: [],
	...over,
});

const buy = (category: string, time: string): PlanPurchase => ({
	category,
	merchantName: null,
	merchantRaw: "TEST",
	amount: "1500",
	occurredAt: at(8, time),
});

const going = (over: Partial<PlanChoice> = {}): PlanChoice => ({
	patternId: PID,
	choice: "going",
	placeName: "Leves",
	at: at(8, "12:00"),
	...over,
});

/** Spaces in prices may be non-breaking; compare with plain ones. */
const plain = (s: string) => s.replace(/[  ]/g, " ");

describe("planNudges: the demo Tuesday", () => {
	it("plans exactly one nudge 45 minutes before the window", () => {
		const out = planNudges(input());
		assert.equal(out.length, 1);
		const n = out[0];
		assert.ok(n);
		assert.equal(n.kind, "nudge");
		assert.equal(n.fireAt, at(8, "16:39").toISOString());
		assert.equal(n.title, "Before Burger King today?");
		assert.equal(n.patternId, PID);
		assert.equal(n.id, `nudge:${PID}:2026-12-08`);
	});

	it("the body names 2 places with minutes and prices and ends with the goal", () => {
		const n = planNudges(input())[0];
		assert.ok(n);
		const body = plain(n.body);
		const lines = body.split("\n");
		assert.equal(lines.length, 3);
		for (const line of lines.slice(0, 2))
			assert.match(line, /^.+, \d+ min walk, \d[\d ]* Ft$/);
		assert.match(body, /for your Japan trip\.$/);
	});

	it("only shows numbers that come from the places and prices", () => {
		const n = planNudges(input())[0];
		assert.ok(n);
		const win = placesFor(pattern(), [japan, delivery], at(8, "17:24"));
		assert.equal(win.places.length, 2);
		const allowed = new Set<string>();
		for (const p of win.places) {
			allowed.add(String(p.walkMinutes));
			allowed.add(p.price.amount);
			allowed.add(p.saves.amount);
		}
		const keep = Math.min(...win.places.map((p) => Number(p.saves.amount)));
		allowed.add(String(keep));
		const nums = plain(n.body)
			.replace(/(\d) (?=\d{3}\b)/g, "$1")
			.match(/\d+/g);
		assert.ok(nums?.length);
		for (const num of nums) assert.ok(allowed.has(num), `unexpected ${num}`);
	});

	it("the url opens the nudge card at the window", () => {
		const n = planNudges(input())[0];
		assert.ok(n);
		assert.equal(
			n.url,
			`/nudge/${PID}?at=${encodeURIComponent(at(8, "17:24").toISOString())}`,
		);
	});
});

describe("planNudges: which patterns get a nudge", () => {
	it("none without a conflicting goal", () => {
		assert.deepEqual(planNudges(input({ goals: [delivery] })), []);
	});

	it("none without a window", () => {
		assert.deepEqual(
			planNudges(input({ patterns: [pattern({ window: null })] })),
			[],
		);
	});

	it("a pattern covered by a goal gets the nudge even without a savings goal", () => {
		const out = planNudges(
			input({
				goals: [delivery],
				patterns: [pattern({ coveredByGoalId: delivery.id })],
			}),
		);
		assert.equal(out.length, 1);
		assert.match(out[0]?.body ?? "", /less than usual\.$/);
	});

	it("none when no cheaper place exists", () => {
		assert.deepEqual(planNudges(input({ places: [] })), []);
	});
});

describe("planNudges: today's nudge", () => {
	const today = (over: Partial<PlanInput>) =>
		planNudges(input({ now: TUESDAY, ...over }));

	it("is planned on Tuesday morning with nothing happened yet", () => {
		assert.equal(today({}).length, 1);
	});

	it("is cancelled by a fast food purchase today", () => {
		assert.deepEqual(today({ today: [buy("fast_food", "12:00")] }), []);
	});

	it("is cancelled when a choice for the pattern exists today", () => {
		const out = today({ choices: [going()] });
		assert.ok(out.every((n) => n.kind !== "nudge"));
		assert.equal(
			today({ choices: [going({ choice: "fine", placeName: null })] }).length,
			0,
		);
	});

	it("a choice for another pattern does not cancel it", () => {
		const other = going({ patternId: "00000000-0000-4000-8000-0000000000a2" });
		assert.equal(
			today({ choices: [other] }).filter((n) => n.kind === "nudge").length,
			1,
		);
	});

	it("is cancelled by a food purchase in another category within 3 h", () => {
		assert.deepEqual(today({ today: [buy("delivery", "15:00")] }), []);
		assert.deepEqual(today({ today: [buy("groceries", "14:24")] }), []);
	});

	it("is not cancelled by a food purchase more than 3 h before", () => {
		assert.equal(today({ today: [buy("delivery", "14:23")] }).length, 1);
		assert.equal(today({ today: [buy("delivery", "11:00")] }).length, 1);
	});

	it("is not cancelled by a coffee purchase", () => {
		assert.equal(today({ today: [buy("coffee", "16:00")] }).length, 1);
	});

	it("a nudge whose time has passed is not returned", () => {
		assert.deepEqual(
			planNudges(input({ now: at(8, "16:40") })).filter((n) =>
				n.id.endsWith("2026-12-08"),
			),
			[],
		);
	});

	it("a purchase today does not cancel next week's window", () => {
		// Sunday 6th to Saturday 12th: only one Tuesday in the horizon.
		assert.equal(
			planNudges(input({ today: [buy("fast_food", "12:00")] })).length,
			1,
		);
	});
});

describe("planNudges: long weekday and the calendar", () => {
	const klass = (start: string, end: string) => ({
		kind: "class" as const,
		startsAt: at(8, start),
		endsAt: at(8, end),
	});

	it("skips a Tuesday with classes totalling under 5 h", () => {
		const out = planNudges(input({ events: [klass("09:00", "12:00")] }));
		assert.deepEqual(out, []);
	});

	it("keeps a Tuesday whose classes add up to 5 h or more", () => {
		const out = planNudges(
			input({ events: [klass("09:00", "12:00"), klass("13:00", "15:00")] }),
		);
		assert.equal(out.length, 1);
	});

	it("keeps it when there are no events that day", () => {
		const other = {
			kind: "class" as const,
			startsAt: at(9, "09:00"),
			endsAt: at(9, "10:00"),
		};
		assert.equal(planNudges(input({ events: [other] })).length, 1);
		assert.equal(planNudges(input({ events: [] })).length, 1);
	});

	it("does not skip a pattern that is not about long days", () => {
		const p = pattern({
			situation: {
				kind: "weekday",
				weekday: "tue",
				timeOfDay: "evening",
				label: "Tuesdays",
			},
		});
		const out = planNudges(
			input({ patterns: [p], events: [klass("09:00", "12:00")] }),
		);
		assert.equal(out.length, 1);
	});
});

describe("planNudges: the evening line", () => {
	const choiceDay = (over: Partial<PlanInput> = {}) =>
		planNudges(input({ now: TUESDAY, choices: [going()], ...over }));

	it("appears with a going choice today, at 21:00", () => {
		const e = choiceDay().find((n) => n.kind === "evening");
		assert.ok(e);
		assert.equal(e.fireAt, at(8, "21:00").toISOString());
		assert.equal(e.patternId, null);
		assert.equal(e.url, "/");
	});

	it("says what it kept when kept is set", () => {
		const e = choiceDay({ choices: [going({ kept: huf("1460") })] }).find(
			(n) => n.kind === "evening",
		);
		assert.ok(e);
		assert.equal(
			plain(e.body),
			"You picked Leves today. 1 460 Ft stayed with your Japan trip.",
		);
	});

	it("does not claim savings without kept", () => {
		const e = choiceDay().find((n) => n.kind === "evening");
		assert.ok(e);
		assert.doesNotMatch(e.body, /stayed with/);
		assert.match(e.body, /Leves/);
	});

	it("does not appear without a going choice", () => {
		const fine = going({ choice: "fine", placeName: null });
		assert.equal(
			choiceDay({ choices: [fine] }).filter((n) => n.kind === "evening").length,
			0,
		);
		assert.equal(
			planNudges(input({ now: TUESDAY })).filter((n) => n.kind === "evening")
				.length,
			0,
		);
	});
});

describe("quiet hours", () => {
	/** Every place open round the clock, so only the sequence rules decide. */
	const openAllDay = (): Place[] => {
		const base = placesFor(pattern(), [japan], at(8, "17:24")).places.map(
			(p) => p.place,
		);
		const day = { open: "00:00", close: "23:59" };
		return base.map((p) => ({
			...p,
			hours: {
				mon: day,
				tue: day,
				wed: day,
				thu: day,
				fri: day,
				sat: day,
				sun: day,
			},
		}));
	};

	const planAt = (time: string) =>
		planNudges(
			input({
				places: openAllDay(),
				patterns: [pattern({ window: { weekday: "tue", time } })],
			}),
		);

	it("a window at 22:30 (nudge 21:45) is planned", () => {
		const out = planAt("22:30");
		assert.equal(out.length, 1);
		assert.equal(out[0]?.fireAt, at(8, "21:45").toISOString());
	});

	it("a window at 23:00 (nudge 22:15) is not", () => {
		assert.deepEqual(planAt("23:00"), []);
	});
});

describe("goalShort", () => {
	it("shortens a goal to its own words", () => {
		assert.equal(goalShort("Japan trip next summer"), "your Japan trip");
		assert.equal(goalShort("save for a new bike"), "your new bike");
		assert.equal(goalShort("Laptop"), "your Laptop");
	});
});

describe("conflictingGoal", () => {
	it("prefers the covering goal", () => {
		const p = pattern({ coveredByGoalId: delivery.id });
		assert.equal(conflictingGoal(p, [japan, delivery]), delivery);
	});

	it("a savings goal conflicts with discretionary categories", () => {
		assert.equal(conflictingGoal(pattern(), [delivery, japan]), japan);
		assert.equal(
			conflictingGoal(pattern({ category: "coffee" }), [japan]),
			japan,
		);
	});

	it("is null for groceries, and without a savings goal", () => {
		assert.equal(
			conflictingGoal(pattern({ category: "groceries" }), [japan]),
			null,
		);
		assert.equal(conflictingGoal(pattern(), [delivery]), null);
		assert.equal(conflictingGoal(pattern(), []), null);
	});
});

// #199: a "shop" that reads like a person's name never reaches the lock
// screen or the AI; the category is said instead.
test("a person's name as the shop is never said", async () => {
	const named = pattern({ shop: "Kovács Anna" });
	const [n] = planNudges(input({ patterns: [named] }));
	assert.ok(n);
	assert.ok(!`${n.title} ${n.body}`.includes("Kovács"), n.title);
	assert.match(n.title, /^Before fast food today\?$/i);
	const sent: unknown[] = [];
	await fittingNearby(
		[
			{
				id: "node/1",
				name: "Bakery",
				kind: "bakery",
				cuisine: [],
				vegetarian: false,
				lat: 47.4877,
				lng: 19.0583,
			},
		],
		{ lat: 47.4875, lng: 19.0581 },
		{
			usual: usualName(named),
			goalWords: "mask test goal",
			exclude: [],
			ask: (async (o: { input: unknown }) => {
				sent.push(o.input);
				return null;
			}) as never,
		},
	);
	assert.ok(sent.length > 0);
	assert.ok(!JSON.stringify(sent).includes("Kovács"));
});
