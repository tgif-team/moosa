import assert from "node:assert/strict";
import { test } from "node:test";
import {
	type DailyReview,
	dailyReviewSchema,
	tierForScore,
} from "@moosa/shared";
import { computeDailyReview, NEUTRAL } from "../../src/lib/score/index";
import { addDays, weekday } from "./helpers";
import { buildPersona, PERSONA_FROM, PERSONA_TO } from "./persona";

const { b, make, fixed } = buildPersona();
const reviews: DailyReview[] = [];
for (let d = PERSONA_FROM; d <= PERSONA_TO; d = addDays(d, 1))
	reviews.push(dailyReviewSchema.parse(computeDailyReview(make(d))));
const scored = reviews.filter((r) => r.score !== null);

const topReason = (r: DailyReview) =>
	[...r.contributors]
		.filter((c) => c.value !== null)
		.sort(
			(a, b) =>
				Math.abs(((b.value ?? 0) - NEUTRAL) * b.weight) -
				Math.abs(((a.value ?? 0) - NEUTRAL) * a.weight),
		)[0]?.reason ?? "Quiet day";

test("persona: last 14 days table (printed) and distribution", () => {
	const lines = ["date        day  score  tier    stage  top reason"];
	for (const r of reviews.slice(-14))
		lines.push(
			`${r.date}  ${weekday(r.date)}  ${String(r.score).padStart(5)}  ${(r.tier?.key ?? "-").padEnd(6)}  ${r.stage.padEnd(5)}  ${topReason(r)}`,
		);
	const count = (k: string) => scored.filter((r) => r.tier?.key === k).length;
	const dist = {
		green: count("green"),
		yellow: count("yellow"),
		red: count("red"),
	};
	lines.push(
		`distribution over ${scored.length} scored days: ${JSON.stringify(dist)}`,
	);
	console.log(`\n${lines.join("\n")}\n`);

	assert.ok(dist.yellow > scored.length / 2, "most days are yellow");
	assert.ok(dist.green >= 2, "some days are green");
	assert.ok(
		dist.red >= 1 && dist.red <= scored.length * 0.2,
		"few days are red",
	);
});

test("persona: stages over the six weeks", () => {
	assert.equal(reviews[0].stage, "learning");
	assert.equal(reviews[6].stage, "learning");
	assert.equal(reviews[7].stage, "early");
	assert.equal(reviews.at(-1)?.stage, "full");
});

test("persona: every review is valid and explains itself", () => {
	const ids = new Set(b.transactions.map((t) => t.id));
	for (const r of scored) {
		assert.equal(r.tier?.key, tierForScore(r.score as number).key);
		assert.equal(r.contributors.length, 4);
		for (const c of r.contributors) {
			assert.ok(c.reason.length > 0);
			for (const id of c.transactionIds) {
				assert.ok(ids.has(id), `${r.date} cites an unknown transaction`);
				assert.ok(!fixed.includes(id), `${r.date} cites a fixed cost`);
			}
		}
		assert.ok(r.insight.length > 0);
	}
});

test("persona: deadline nights with delivery score below the typical day", () => {
	// Deadline nights (the evening before a deadline) without a Pause.
	for (const d of ["2026-11-04", "2026-11-11", "2026-11-18", "2026-11-25"]) {
		const r = reviews.find((x) => x.date === d);
		assert.ok(r?.score !== null && (r?.score ?? 100) < 60, `${d}: ${r?.score}`);
		const wolt = b.transactions.find(
			(t) =>
				t.merchantName === "Wolt" &&
				new Date(t.occurredAt).toLocaleDateString("en-CA", {
					timeZone: "Europe/Budapest",
				}) === d,
		);
		assert.ok(wolt, `${d} has a delivery`);
		const goals = r?.contributors.find((c) => c.key === "goals");
		assert.ok(
			goals?.transactionIds.includes(wolt.id),
			`${d} links the delivery`,
		);
	}
});

test("persona: the Pause where the user left delivery lifts that deadline night", () => {
	const left = reviews.find((x) => x.date === "2026-11-24");
	const c = left?.contributors.find((x) => x.key === "conscious_choices");
	assert.ok((c?.value ?? 0) > NEUTRAL);
	assert.match(c?.reason ?? "", /Left food delivery/);
	assert.ok((left?.score ?? 0) >= 60);
});

test("persona: the planned birthday night is not off rhythm", () => {
	const r = reviews.find((x) => x.date === "2026-11-21");
	assert.notEqual(r?.tier?.key, "red");
	const rhythm = r?.contributors.find((x) => x.key === "spending_rhythm");
	assert.match(rhythm?.reason ?? "", /Anna's birthday/);
});

test("persona: goal check-in and today's room on the last day", () => {
	const last = reviews.at(-1) as DailyReview;
	assert.equal(last.goalCheckIns.length, 3);
	assert.ok(last.todaysRoom);
	assert.equal(last.todaysRoom?.amount.currency, "HUF");
	assert.ok(Number(last.todaysRoom?.amount.amount) >= 0);
});
