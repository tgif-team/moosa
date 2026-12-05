// "Trained today" and the weekly gym question (#145) against the local dev
// database. Skipped when the database isn't running (`pnpm db:up`) or the
// gym_checkins table isn't there yet (`pnpm db:push`). Rows are for a
// throwaway user.
//   pnpm --filter @moosa/api exec tsx --test test/gym-routes.test.ts
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import type { GymWeek, WorkoutToday } from "@moosa/shared";

process.env.DATABASE_URL ??=
	"postgres://postgres:postgres@localhost:5433/moosa";
const { db, eq, sql, transactions, user, workouts } = await import("@moosa/db");
const { workoutsRouter } = await import("../src/routes/workouts");
const { gymRouter } = await import("../src/routes/gym");
const { claimWeek } = await import("../src/lib/gym/store");

const online = await db.execute(sql`select 1 from gym_checkins limit 1`).then(
	() => true,
	() => false,
);
const skip = online
	? false
	: "local database or gym_checkins not there (pnpm db:up, pnpm db:push)";

const ME = `test-gym-${randomUUID()}`;
// Sunday 6 Dec 2026, 19:15 in Budapest.
let now = new Date("2026-12-06T18:15:00Z");
const deps = { userId: async () => ME, now: () => now };
const work = workoutsRouter(deps);
const gym = gymRouter(deps);

const call = async <T>(
	router: {
		request: (p: string, i?: RequestInit) => Response | Promise<Response>;
	},
	method: string,
	path: string,
	body?: unknown,
) => {
	const res = await router.request(path, {
		method,
		headers: { "Content-Type": "application/json" },
		body: body === undefined ? undefined : JSON.stringify(body),
	});
	return { status: res.status, body: (await res.json()) as T };
};

const addGymPayments = () =>
	db.insert(transactions).values(
		["2026-10-31T07:00:00Z", "2026-11-30T07:00:00Z"].map((at) => ({
			userId: ME,
			amount: "12990",
			currency: "HUF",
			merchantRaw: "CORVIN FITNESS BUDAPEST",
			merchantName: "Corvin Fitness",
			category: "subscription",
			occurredAt: new Date(at),
			source: "manual" as const,
		})),
	);

before(async () => {
	if (!online) return;
	await db
		.insert(user)
		.values({ id: ME, name: "Gym test", email: `${ME}@example.test` });
});

after(async () => {
	if (online) await db.delete(user).where(eq(user.id, ME));
	await (db.$client as { end: () => Promise<void> }).end();
});

test("without a gym payment, Today offers nothing and assumes nothing", {
	skip,
}, async () => {
	const r = await call<WorkoutToday>(work, "GET", "/today");
	assert.equal(r.status, 200);
	assert.deepEqual(r.body, {
		potentiallyTrains: false,
		merchant: null,
		monthlyCost: null,
		trained: null,
	});
});

test("Trained today writes one user workout, and undo removes only it", {
	skip,
}, async () => {
	await addGymPayments();
	const before = await call<WorkoutToday>(work, "GET", "/today");
	assert.equal(before.body.potentiallyTrains, true);
	assert.equal(before.body.merchant, "Corvin Fitness");
	assert.equal(before.body.trained, null);

	const put = await call<WorkoutToday>(work, "PUT", "/today");
	assert.equal(put.body.trained, "user");
	await call<WorkoutToday>(work, "PUT", "/today");
	const rows = await db.select().from(workouts).where(eq(workouts.userId, ME));
	assert.equal(rows.length, 1, "a second tap adds nothing");
	assert.equal(rows[0]?.source, "user");

	// A recorded workout the same day stays when the tap is undone.
	await db.insert(workouts).values({
		userId: ME,
		startedAt: new Date("2026-12-06T08:00:00Z"),
		endedAt: new Date("2026-12-06T09:00:00Z"),
		source: "seed",
	});
	const del = await call<WorkoutToday>(work, "DELETE", "/today");
	assert.equal(del.body.trained, "recorded");
	const left = await db.select().from(workouts).where(eq(workouts.userId, ME));
	assert.deepEqual(
		left.map((w) => w.source),
		["seed"],
	);
	await db.delete(workouts).where(eq(workouts.userId, ME));
	assert.equal(
		(await call<WorkoutToday>(work, "GET", "/today")).body.trained,
		null,
	);
});

test("the week is claimed once, and an in-app answer is never re-asked", {
	skip,
}, async () => {
	assert.equal(await claimWeek(ME, "2026-11-30", now), true);
	assert.equal(await claimWeek(ME, "2026-11-30", now), false);
	// Answered in the app first (the week before): the timer leaves it alone.
	await call<GymWeek>(gym, "PUT", "/week", {
		week: "2026-11-23",
		answer: "few",
	});
	assert.equal(await claimWeek(ME, "2026-11-23", now), false);
});

test("answers are stored; the third Not this week in a row brings the cost line, once", {
	skip,
}, async () => {
	const weeks = ["2026-11-16", "2026-11-23", "2026-11-30"];
	const answer = async (week: string, a: string, at: string) => {
		now = new Date(at);
		return call<GymWeek>(gym, "PUT", "/week", { week, answer: a });
	};
	const first = await answer(
		weeks[0] as string,
		"none",
		"2026-11-22T18:15:00Z",
	);
	assert.equal(first.status, 200);
	assert.equal(first.body.line, null);
	assert.equal(
		(await answer(weeks[1] as string, "none", "2026-11-29T18:15:00Z")).body
			.line,
		null,
	);
	const third = await answer(
		weeks[2] as string,
		"none",
		"2026-12-06T18:15:00Z",
	);
	assert.equal(
		third.body.line,
		"Your membership is 12\u00A0990\u00A0Ft a month and you haven't been lately. Keep it, pause it, or keep going?",
	);
	assert.equal(third.body.answer, "none");
	// Sent again, or a fourth week the same: never twice.
	assert.equal(
		(await answer(weeks[2] as string, "none", "2026-12-06T18:20:00Z")).body
			.line,
		null,
	);
	assert.equal(
		(await answer("2026-12-07", "none", "2026-12-13T18:15:00Z")).body.line,
		null,
	);

	const read = await call<GymWeek>(gym, "GET", "/week?week=2026-12-07");
	assert.deepEqual(read.body, {
		week: "2026-12-07",
		answer: "none",
		potentiallyTrains: true,
		line: null,
	});
});

test("a week too old, not a Monday, or an unknown answer is refused", {
	skip,
}, async () => {
	now = new Date("2026-12-06T18:15:00Z");
	assert.equal(
		(await call(gym, "PUT", "/week", { week: "2026-11-16", answer: "once" }))
			.status,
		400,
	);
	assert.equal(
		(await call(gym, "PUT", "/week", { week: "2026-12-01", answer: "once" }))
			.status,
		400,
	);
	assert.equal(
		(await call(gym, "PUT", "/week", { answer: "always" })).status,
		400,
	);
	assert.equal((await call(gym, "GET", "/week?week=nope")).status, 400);
});
