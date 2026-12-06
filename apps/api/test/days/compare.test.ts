import assert from "node:assert/strict";
import { test } from "node:test";
import {
	compareDays,
	comparisonSentence,
	ROBUST_RATIO,
} from "../../src/lib/days/compare";
import { shiftDay } from "../../src/lib/patterns/similar";
import type {
	RawEvent,
	RawTransaction,
	RawWindow,
} from "../../src/lib/review/load";

const NOW = new Date("2026-12-05T10:00:00+01:00");
const ago = (back: number) => shiftDay("2026-12-05", -back);
const at = (date: string, time: string) => new Date(`${date}T${time}:00+01:00`);

let n = 0;
const buy = (
	back: number,
	amount: number,
	category = "delivery",
	extra: Partial<RawTransaction> = {},
): RawTransaction => ({
	id: `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`,
	amount: String(amount),
	currency: "HUF",
	// A different merchant every time: nothing here is a recurring bill.
	merchantRaw: `SHOP ${n}`,
	merchantName: null,
	category,
	occurredAt: at(ago(back), "13:00"),
	source: "seed",
	locationType: null,
	...extra,
});

const lesson = (back: number, from = "09:00", to = "14:00"): RawEvent => ({
	kind: "class",
	title: "Class",
	startsAt: at(ago(back), from),
	endsAt: at(ago(back), to),
});

// Busy on odd days back 1..11, free on even days 2..10: 6 busy, 5 free.
const BUSY = [1, 3, 5, 7, 9, 11];
const FREE = [2, 4, 6, 8, 10];

/** One purchase per day in the calendar's span, amounts by side. */
function scenario(
	busyAmount: number | number[],
	freeAmount: number | number[],
) {
	const pick = (a: number | number[], i: number) =>
		typeof a === "number" ? a : (a[i] as number);
	const transactions = [
		...BUSY.map((b, i) => buy(b, pick(busyAmount, i))),
		...FREE.map((b, i) => buy(b, pick(freeAmount, i))),
	];
	const raw: RawWindow = {
		transactions,
		events: BUSY.map((b) => lesson(b)),
		workouts: [],
		goals: [],
		reflections: [],
	};
	return raw;
}

test("busy days that cost 3x: both comparisons, busy higher, exact words", () => {
	const out = compareDays(scenario(4200, 1400), NOW);
	assert.deepEqual(
		out.map((c) => c.id),
		["busy_free:food", "busy_free:all"],
	);
	const [food, all] = out;
	assert.equal(food?.higher, "busy");
	assert.equal(food?.ratio, 3);
	assert.equal(food?.busy.days, 6);
	assert.equal(food?.free.days, 5);
	assert.deepEqual(food?.busy.perDay, { amount: "4200", currency: "HUF" });
	assert.deepEqual(food?.free.perDay, { amount: "1400", currency: "HUF" });
	// Newest first.
	assert.deepEqual(food?.busy.dates, BUSY.map(ago));
	assert.deepEqual(food?.free.dates, FREE.map(ago));
	assert.equal(
		food?.sentence,
		"On days with 4 or more hours booked you spend 3× as much on eating out and delivery as on free days: about 4 200 Ft a day against 1 400 Ft.",
	);
	assert.equal(
		all?.sentence,
		"On days with 4 or more hours booked you spend 3× as much as on free days: about 4 200 Ft a day against 1 400 Ft.",
	);
	// Plain spaces, like formatMoney: no no-break or thin spaces.
	assert.doesNotMatch(food?.sentence ?? "", /[   ]/);
});

test("free days that cost more: the sentence turns around", () => {
	const [food] = compareDays(scenario(1400, 4200), NOW);
	assert.equal(food?.higher, "free");
	assert.equal(
		food?.sentence,
		"On free days you spend 3× as much on eating out and delivery as on days with 4 or more hours booked: about 4 200 Ft a day against 1 400 Ft.",
	);
});

test("the ratio keeps one decimal, and a whole one has none", () => {
	const base = {
		group: "all" as const,
		busy: { days: 6, perDay: { amount: "2300", currency: "HUF" } },
		free: { days: 5, perDay: { amount: "1000", currency: "HUF" } },
		higher: "busy" as const,
	};
	assert.match(
		comparisonSentence({ ...base, ratio: 2.3 } as never),
		/spend 2\.3× as much as/,
	);
	assert.match(
		comparisonSentence({ ...base, ratio: 2 } as never),
		/spend 2× as much as/,
	);
});

test("under 1.5 times is not shown", () => {
	assert.deepEqual(compareDays(scenario(2800, 2000), NOW), []);
	assert.equal(compareDays(scenario(3000, 2000), NOW).length > 0, true);
});

test("the gap must be worth saying: under 800 Ft a day is not, 800 is", () => {
	assert.deepEqual(compareDays(scenario(1400, 700), NOW), []);
	assert.ok(compareDays(scenario(1500, 700), NOW).length > 0);
});

test("4 days on a side is too few, 5 is enough", () => {
	const raw = scenario(4200, 1400);
	// Drop the oldest busy day: calendar then ends at back 9, so free = 4.
	const four: RawWindow = {
		...raw,
		events: raw.events.filter((e) => e.startsAt > at(ago(10), "00:00")),
	};
	assert.deepEqual(compareDays(four, NOW), []);
	// Only 4 busy days.
	const fourBusy: RawWindow = {
		...raw,
		events: raw.events.slice(0, 4),
		transactions: raw.transactions,
	};
	assert.deepEqual(compareDays(fourBusy, NOW), []);
	assert.ok(compareDays(raw, NOW).length > 0);
});

test("one outlier day does not make a comparison", () => {
	assert.ok(ROBUST_RATIO > 1);
	// Without the 20 000 Ft day the busy side is the same as the free side.
	const raw = scenario([20000, 1000, 1000, 1000, 1000, 1000], 1000);
	assert.deepEqual(compareDays(raw, NOW), []);
	// The same total spread over the days would be a pattern.
	assert.ok(compareDays(scenario(4000, 1000), NOW).length > 0);
});

test("days before the first calendar event are never free", () => {
	const raw = scenario(4200, 1400);
	// Old days with a big spend and no calendar yet.
	raw.transactions.push(...[12, 13, 14, 15, 16].map((b) => buy(b, 9000)));
	const [food] = compareDays(raw, NOW);
	assert.equal(food?.free.days, 5);
	assert.deepEqual(food?.free.perDay, { amount: "1400", currency: "HUF" });
	assert.ok(food?.free.dates.every((d) => d >= ago(11)));
	assert.ok(food?.busy.dates.every((d) => d >= ago(11)));

	// And with too few free days left they cannot fill the gap.
	const few: RawWindow = {
		...raw,
		events: [1, 3, 5, 7, 9].map((b) => lesson(b)),
	};
	assert.deepEqual(compareDays(few, NOW), []);
});

test("fixed costs are ignored", () => {
	const raw = scenario(4200, 1400);
	// A huge rent payment on a busy day, and a subscription on a free one.
	raw.transactions.push(
		buy(1, 150000, "rent"),
		buy(2, 90000, "subscription"),
		buy(3, 40000, "other", { merchantRaw: "NETFLIX.COM" }),
	);
	const all = compareDays(raw, NOW).find((c) => c.group === "all");
	assert.deepEqual(all?.busy.perDay, { amount: "4200", currency: "HUF" });
	assert.deepEqual(all?.free.perDay, { amount: "1400", currency: "HUF" });
});

test("the food group counts only fast food, delivery and restaurants", () => {
	const raw = scenario(3000, 1000);
	// Groceries and coffee are the same on both sides, and large.
	for (const b of [...BUSY, ...FREE])
		raw.transactions.push(buy(b, 5000, "groceries"), buy(b, 2000, "coffee"));
	// A restaurant and fast food on the busy side only.
	for (const b of BUSY) raw.transactions.push(buy(b, 1000, "restaurant"));
	for (const b of BUSY) raw.transactions.push(buy(b, 500, "fast_food"));
	const out = compareDays(raw, NOW);
	assert.deepEqual(
		out.map((c) => c.id),
		["busy_free:food"],
	);
	assert.deepEqual(out[0]?.busy.perDay, { amount: "4500", currency: "HUF" });
	assert.deepEqual(out[0]?.free.perDay, { amount: "1000", currency: "HUF" });
});

test("no calendar, no comparison; other currencies are not added", () => {
	assert.deepEqual(
		compareDays({ ...scenario(4200, 1400), events: [] }, NOW),
		[],
	);
	const raw = scenario(4200, 1400);
	raw.transactions.push(buy(1, 99999, "delivery", { currency: "EUR" }));
	const [food] = compareDays(raw, NOW);
	assert.deepEqual(food?.busy.perDay, { amount: "4200", currency: "HUF" });
});
