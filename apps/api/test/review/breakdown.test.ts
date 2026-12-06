// #266: the score breakdown's "what would have helped" is the engine's own
// maths, on the demo persona, and fast enough for a sheet that opens in
// under a second.
import assert from "node:assert/strict";
import { test } from "node:test";
import { buildGymMembership, buildPersona } from "@moosa/db";
import { formatMoney } from "../../src/lib/money";
import { breakdownFor, helpSentence } from "../../src/lib/review/breakdown";
import { buildWindow, scoreInputFor } from "../../src/lib/review/load";
import { computeDailyReview } from "../../src/lib/score/index";

const NOW = new Date("2026-12-06T10:00:00+01:00");

function personaInput(date: string) {
	const persona = buildPersona(NOW);
	const w = buildWindow(
		{
			transactions: [...persona.transactions, ...buildGymMembership(NOW)].map(
				({ money, ...t }) => ({
					...t,
					amount: money.amount,
					currency: money.currency,
					occurredAt: new Date(t.occurredAt),
				}),
			),
			events: persona.calendarEvents.map((e) => ({
				...e,
				startsAt: new Date(e.startsAt),
				endsAt: new Date(e.endsAt),
			})),
			workouts: persona.workouts.map((x) => ({
				startedAt: new Date(x.startedAt),
			})),
			goals: [{ ...persona.goal, id: "00000000-0000-4000-9000-00000000000b" }],
			reflections: [],
		},
		date,
		date,
	);
	return scoreInputFor(w, date);
}

test("each help is the engine's own score without that purchase", () => {
	const input = personaInput("2026-12-05");
	const base = computeDailyReview(input);
	const started = performance.now();
	const out = breakdownFor(input, base);
	const took = performance.now() - started;
	// Well under a second on a quiet machine; loose so a busy CI run passes.
	assert.ok(took < 3000, `took ${Math.round(took)} ms`);
	const counted = base.contributors.filter((c) => c.value !== null);
	assert.deepEqual(
		out.parts.map((p) => p.key),
		counted.map((c) => c.key),
	);
	const helps = out.parts.flatMap((p) => (p.help ? [p.help] : []));
	const named = helps.map((h) => h.transactionId);
	assert.equal(new Set(named).size, named.length, "each purchase once");
	assert.ok(helps.length > 0, "the persona's yesterday has something to gain");
	for (const h of helps) {
		const again = computeDailyReview({
			...input,
			transactions: input.transactions.filter((t) => t.id !== h.transactionId),
		});
		assert.equal(h.dayScore, again.score);
		assert.equal(h.gain, (again.score ?? 0) - (base.score ?? 0));
		assert.match(
			h.text,
			/^Letting .+ wait would have made the day \d+, \d+ points? higher\.$/,
		);
		assert.doesNotMatch(h.text, /·|a purchase \(/);
	}
});

test("the sentence names the shop, the time and the amount", () => {
	const t = {
		id: "00000000-0000-4000-9000-000000000001",
		money: { amount: "2490.00", currency: "HUF" },
		merchantRaw: "KFC 0042 BUDAPEST",
		merchantName: "KFC",
		category: "fast_food",
		occurredAt: "2026-12-05T21:40:00.000Z",
		source: "seed" as const,
	};
	assert.equal(
		helpSentence(t, 78, 6),
		`Letting KFC (22:40, ${formatMoney(2490, "HUF")}) wait would have made the day 78, 6 points higher.`,
	);
	assert.equal(
		helpSentence({ ...t, occurredAt: "2026-12-05T11:00:00.000Z" }, 61, 1),
		`Letting KFC (${formatMoney(2490, "HUF")}) wait would have made the day 61, 1 point higher.`,
	);
});
