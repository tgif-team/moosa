import assert from "node:assert/strict";
import { test } from "node:test";
import { periodFromWords } from "../../src/lib/moosa/period";
import {
	adviceLike,
	buildReport,
	ownDataQuestion,
	type ReportData,
	type ReportRow,
} from "../../src/lib/moosa/report";

const today = "2026-12-06";

const row = (
	id: string,
	day: string,
	amount: string,
	over: Partial<ReportRow> = {},
): ReportRow => ({
	id,
	amount,
	currency: "HUF",
	shop: "Wolt",
	category: "delivery",
	occurredAt: new Date(`${day}T19:00:00+01:00`),
	dateOnly: false,
	fixedCost: false,
	...over,
});

const data = (
	rows: ReportRow[],
	over: Partial<ReportData> = {},
): ReportData => ({
	rows,
	firstDay: "2025-09-01",
	days: new Map(),
	specialDays: [],
	...over,
});

test("the Hungarian 'már' is not March", () => {
	assert.deepEqual(
		periodFromWords("Mennyit költöttem már ebben a hónapban?", today),
		{
			kind: "month",
			from: "2026-12-01",
			to: "2026-12-06",
			partial: true,
		},
	);
	assert.equal(
		periodFromWords("Mennyit költöttem már ma?", today)?.from,
		today,
	);
	assert.equal(periodFromWords("How was March?", today)?.from, "2026-03-01");
});

test("'last 0 days' is still a whole day", () => {
	const p = periodFromWords("last 0 days spending", today);
	assert.ok(p && p.from <= p.to);
});

test("asking what to do is not an own-data question", () => {
	for (const q of [
		"What should I eat this month?",
		"Should I spend 5000 on a laptop?",
		"Should I invest in crypto?",
		"Érdemes ebben a hónapban hitelt felvenni?",
	]) {
		assert.ok(adviceLike(q), q);
		assert.ok(!ownDataQuestion(q, today), q);
	}
	for (const q of ["How was my November?", "Was November more than usual?"])
		assert.ok(ownDataQuestion(q, today), q);
});

test("with the calendar off, habits and score reasons stay out", () => {
	const rows = [
		row("a", "2026-11-03", "4600.00", {
			pattern: "food delivery on long Fridays",
		}),
		row("b", "2026-11-04", "4600.00"),
	];
	const days = new Map([
		[
			"2026-11-03",
			{ score: 40, reasons: ["Booked until 19:00"], longDay: true },
		],
	]);
	const opts = { today, lang: "en" as const, refFor: (r: ReportRow) => r.id };
	const p = periodFromWords("November", today);
	assert.ok(p);
	const off = JSON.stringify(
		buildReport(p, data(rows, { days }), { ...opts, calendar: false }),
	);
	assert.ok(!off.includes("long Fridays"));
	assert.ok(!off.includes("Booked until"));
	assert.ok(!off.includes("longDay"));
	const on = JSON.stringify(buildReport(p, data(rows, { days }), opts));
	assert.ok(on.includes("long Fridays"));
	assert.ok(on.includes("Booked until"));
});

test("another year is named in the range, and a comparison keeps both sides", () => {
	const rows = [
		row("a", "2025-11-10", "1000.00"),
		row("b", "2026-11-10", "3000.00"),
	];
	const p = periodFromWords("November 2025 vs November", today);
	assert.ok(p?.compare);
	const r = buildReport(p, data(rows), {
		today,
		lang: "en",
		refFor: (x) => x.id,
	});
	assert.equal(r.range, "1–30 November 2025");
	const [cat] = (r.compare as { categories: Record<string, string>[] })
		.categories;
	assert.equal(cat?.asked, "1 000 Ft");
	assert.equal(cat?.compared, "3 000 Ft");
});

test("nothing spent in either period is 'about the same'", () => {
	const p = periodFromWords("November vs October", today);
	assert.ok(p);
	const r = buildReport(p, data([row("a", "2026-09-10", "1000.00")]), {
		today,
		lang: "en",
		refFor: (x) => x.id,
	});
	assert.match(String((r.compare as { vs: string }).vs), /^about the same/);
});
