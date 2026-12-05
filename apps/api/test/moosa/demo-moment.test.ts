import assert from "node:assert/strict";
import { test } from "node:test";
import { buildPersona } from "../../../../packages/db/src/seed/persona";
import { demoMoment } from "../../src/lib/moosa/demo-moment";
import { similarDays } from "../../src/lib/patterns/similar";

const iso = (now: string) => demoMoment(new Date(now)).toISOString();

test("the demo moment is last Tuesday 17:15 in Budapest", () => {
	assert.equal(iso("2026-12-05T10:00:00+01:00"), "2026-12-01T16:15:00.000Z");
	assert.equal(iso("2026-12-09T10:00:00+01:00"), "2026-12-08T16:15:00.000Z");
	assert.equal(iso("2026-12-05T23:30:00-08:00"), "2026-12-01T16:15:00.000Z");
});

test("a Tuesday uses the Tuesday before, morning or evening", () => {
	assert.equal(iso("2026-12-08T10:00:00+01:00"), "2026-12-01T16:15:00.000Z");
	assert.equal(iso("2026-12-08T20:00:00+01:00"), "2026-12-01T16:15:00.000Z");
});

test("summer time is one hour earlier in UTC", () => {
	assert.equal(iso("2026-07-03T10:00:00+02:00"), "2026-06-30T15:15:00.000Z");
});

test("the seeded persona gives 4 of 5 long Tuesdays on any day and hour", () => {
	for (let day = 5; day <= 13; day++)
		for (const hour of ["10", "20"]) {
			const now = new Date(
				`2026-12-${String(day).padStart(2, "0")}T${hour}:00:00+01:00`,
			);
			const persona = buildPersona(now);
			const similar = similarDays({
				transactions: persona.transactions.map((t) => ({
					category: t.category,
					occurredAt: new Date(t.occurredAt),
				})),
				events: persona.calendarEvents.map((e) => ({
					kind: e.kind,
					startsAt: new Date(e.startsAt),
					endsAt: new Date(e.endsAt),
				})),
				at: demoMoment(now),
			});
			assert.equal(similar.label, "4 of your last 5 long Tuesdays", `${now}`);
			assert.equal(similar.outcome, "fast_food");
		}
});
