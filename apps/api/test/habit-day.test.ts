// #188: the Pause only quotes a confirmed habit on a day it fits. Pure tests
// for the day logic, and the store against the local database (skipped when
// it isn't running). Rows are for a throwaway user.
//   pnpm --filter @moosa/api exec tsx --test test/habit-day.test.ts
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

process.env.DATABASE_URL ??=
	"postgres://postgres:postgres@localhost:5433/moosa";
const { db, eq, noticedHabits, sql, user } = await import("@moosa/db");
const { budapestWeekday, habitDay, habitFitsDay } = await import(
	"../src/lib/habits/day"
);
const { confirmedHabitsOn } = await import("../src/lib/habits/store");

test("the day comes from each kind of fact key", () => {
	assert.equal(habitDay("weekday:tue"), "tue");
	assert.equal(habitDay("weekday:sun:delivery"), "sun");
	assert.equal(habitDay("ai:-:fast_food:tue"), "tue");
	assert.equal(habitDay("ai:wolt:delivery:-"), null);
	assert.equal(habitDay("weekend:more"), "weekend");
	assert.equal(habitDay("merchant:wolt"), null);
	assert.equal(habitDay("share:delivery"), null);
	assert.equal(habitDay("recurring:bills"), null);
	assert.equal(habitDay("weekday:someday"), null);
});

test("a weekday habit fits only its own day, a weekend one only the weekend", () => {
	assert.ok(habitFitsDay("weekday:tue:fast_food", "tue"));
	assert.ok(!habitFitsDay("weekday:tue:fast_food", "sat"));
	assert.ok(!habitFitsDay("ai:-:fast_food:tue", "sat"));
	assert.ok(habitFitsDay("weekend:more", "sat"));
	assert.ok(habitFitsDay("weekend:more", "sun"));
	assert.ok(!habitFitsDay("weekend:more", "wed"));
	assert.ok(habitFitsDay("merchant:wolt", "sat"));
});

test("the weekday is Budapest's, not UTC's", () => {
	// Sat 5 Dec 2026 23:30 UTC is already Sunday 00:30 in Budapest.
	assert.equal(budapestWeekday(new Date("2026-12-05T23:30:00Z")), "sun");
	assert.equal(budapestWeekday(new Date("2026-12-05T12:00:00Z")), "sat");
	assert.equal(budapestWeekday(new Date("2026-12-01T16:15:00Z")), "tue");
});

const online = await db.execute(sql`select 1`).then(
	() => true,
	() => false,
);
const skip = online ? false : "local database not running (pnpm db:up)";
const ME = `test-habit-day-${randomUUID()}`;

before(async () => {
	if (!online) return;
	await db
		.insert(user)
		.values({ id: ME, name: "Habit day test", email: `${ME}@example.test` });
	const row = (factKey: string, text: string, answer: string | null) => ({
		userId: ME,
		factKey,
		kind: "test",
		text,
		evidence: "test",
		answer,
	});
	await db
		.insert(noticedHabits)
		.values([
			row(
				"weekday:tue:fast_food",
				"Tuesdays are your biggest fast food day.",
				"yes",
			),
			row(
				"weekend:more",
				"You spend more at weekends than on weekdays.",
				"yes",
			),
			row("merchant:wolt", "Wolt is where most of your delivery goes.", "yes"),
			row(
				"weekday:sat",
				"Saturdays are usually your biggest spending day.",
				"no",
			),
		]);
});

after(async () => {
	if (online) await db.delete(user).where(eq(user.id, ME));
	await (db.$client as { end: () => Promise<void> }).end();
});

test("a Saturday checkout gets no Tuesday habit (#188)", { skip }, async () => {
	const saturday = await confirmedHabitsOn(
		ME,
		new Date("2026-12-05T12:00:00Z"),
	);
	assert.deepEqual(saturday.sort(), [
		"Wolt is where most of your delivery goes.",
		"You spend more at weekends than on weekdays.",
	]);
});

test("a Tuesday checkout gets the Tuesday habit, not the weekend one", {
	skip,
}, async () => {
	const tuesday = await confirmedHabitsOn(ME, new Date("2026-12-01T16:15:00Z"));
	assert.deepEqual(tuesday.sort(), [
		"Tuesdays are your biggest fast food day.",
		"Wolt is where most of your delivery goes.",
	]);
});
