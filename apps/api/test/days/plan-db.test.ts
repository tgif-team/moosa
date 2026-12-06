// Day plans and the user's own events (#268) against the local dev
// database. Skipped when the database isn't running or the plan tables
// aren't there yet. Rows are for throwaway users.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { dayPlanSchema } from "@moosa/shared";

process.env.DATABASE_URL ??=
	"postgres://postgres:postgres@localhost:5433/moosa";
const { and, calendarEvents, db, eq, planItems, sql, transactions, user } =
	await import("@moosa/db");
const plan = await import("../../src/lib/days/plan");
const { calendarRouter } = await import("../../src/routes/calendar");

const online = await db.execute(sql`select 1 from plan_items limit 1`).then(
	() => true,
	() => false,
);
const skip = online ? false : "local database or plan tables not there";

const ME = `test-plan-${randomUUID()}`;
const OTHER = `test-plan-${randomUUID()}`;
// Sunday 6 December 2026, 19:00 in Budapest.
const now = new Date("2026-12-06T18:00:00Z");
const TOMORROW = "2026-12-07";
const deps = {
	...plan.defaultPlanDeps({ isLive: () => false }),
	now: () => now,
	budget: async () => ({
		source: "yours" as const,
		monthly: { amount: "250000", currency: "HUF" },
		income: null,
		fixed: null,
		spent: { amount: "190000", currency: "HUF" },
		daysLeft: 25,
		payday: null,
		streams: [],
	}),
};

const router = (who: string) =>
	calendarRouter({
		fetchCalendar: (async () => {
			throw new Error("no fetch");
		}) as never,
		now: () => now,
		userId: async (h) => (h.get("x-anon") ? undefined : who),
	});
const call = async (
	who: string,
	method: string,
	path: string,
	body?: unknown,
	anon = false,
) => {
	const res = await router(who).request(path, {
		method,
		headers: {
			"Content-Type": "application/json",
			...(anon ? { "x-anon": "1" } : {}),
		},
		body: body === undefined ? undefined : JSON.stringify(body),
	});
	return {
		status: res.status,
		body: (await res.json()) as Record<string, unknown>,
	};
};

let calendarEventId = "";

before(async () => {
	if (!online) return;
	await db.insert(user).values([
		{ id: ME, name: "Plan test", email: `${ME}@example.test` },
		{ id: OTHER, name: "Plan other", email: `${OTHER}@example.test` },
	]);
	// A connected calendar's event tomorrow, and an old purchase.
	const [row] = await db
		.insert(calendarEvents)
		.values({
			userId: ME,
			kind: "class",
			title: "Lecture",
			startsAt: new Date("2026-12-07T09:00:00Z"),
			endsAt: new Date("2026-12-07T11:00:00Z"),
			source: "device",
		})
		.returning({ id: calendarEvents.id });
	calendarEventId = row?.id ?? "";
	await db.insert(transactions).values({
		userId: ME,
		amount: "1200",
		currency: "HUF",
		merchantRaw: "COFFEE",
		merchantName: null,
		category: "coffee",
		occurredAt: new Date("2026-02-03T09:00:00Z"),
		source: "manual",
	});
});

after(async () => {
	if (online) {
		await db.delete(user).where(eq(user.id, ME));
		await db.delete(user).where(eq(user.id, OTHER));
	}
	await (db.$client as { end: () => Promise<void> }).end();
});

test("firstDay is the earliest event or purchase ever", { skip }, async () => {
	assert.equal(await plan.firstDayOf(ME), "2026-02-03");
	assert.equal(await plan.firstDayOf(OTHER), null);
});

test("before any write the plan is live, with event: ids", {
	skip,
}, async () => {
	const p = dayPlanSchema.parse(await plan.readDayPlan(ME, TOMORROW, deps));
	assert.equal(p.set, false);
	assert.equal(p.when, "ahead");
	assert.deepEqual(
		p.items.map((i) => i.id),
		[`event:${calendarEventId}`],
	);
	assert.equal(p.items[0]?.source, "calendar");
	// (250 000 − 190 000) / 25 days.
	assert.deepEqual(p.room, {
		kind: "budget",
		amount: { amount: "2400", currency: "HUF" },
	});
	assert.equal(p.conclusion, null);
});

test("adding an event: signed out 401, bad body 400, own event on the plan", {
	skip,
}, async () => {
	assert.equal(
		(
			await call(
				ME,
				"POST",
				"/events",
				{ date: TOMORROW, title: "Yoga", startMin: 1080, endMin: 1140 },
				true,
			)
		).status,
		401,
	);
	assert.equal(
		(
			await call(ME, "POST", "/events", {
				date: TOMORROW,
				title: "Yoga",
				startMin: 1140,
				endMin: 1080,
			})
		).status,
		400,
	);
	assert.equal(
		(
			await call(ME, "POST", "/events", {
				date: "2026-12-20",
				title: "Far",
				startMin: null,
				endMin: null,
			})
		).status,
		400,
	);
	const made = await call(ME, "POST", "/events", {
		date: TOMORROW,
		title: "Yoga",
		startMin: 1080,
		endMin: 1140,
		expected: 3000,
	});
	assert.equal(made.status, 201);
	const id = made.body.id as string;
	const [ev] = await db
		.select()
		.from(calendarEvents)
		.where(eq(calendarEvents.id, id));
	assert.equal(ev?.source, "you");
	assert.equal(ev?.kind, "class");
	assert.equal(ev?.startsAt.toISOString(), "2026-12-07T17:00:00.000Z");

	const p = await plan.readDayPlan(ME, TOMORROW, deps);
	assert.equal(p.set, true);
	const yoga = p.items.find((i) => i.eventId === id);
	assert.equal(yoga?.source, "you");
	assert.equal(yoga?.yours, true);
	assert.equal(yoga?.expected.amount, "3000");
	// The calendar's event was snapshot with the plan.
	assert.ok(
		p.items.some(
			(i) => i.eventId === calendarEventId && !i.id.startsWith("event:"),
		),
	);
});

test("deleting events: only your own Moosa-added ones", { skip }, async () => {
	const made = await call(ME, "POST", "/events", {
		date: "2026-12-01",
		title: "Picnic",
		startMin: null,
		endMin: null,
	});
	assert.equal(made.status, 201);
	const id = made.body.id as string;
	// Someone else, a calendar's event and a non-id: 404.
	assert.equal((await call(OTHER, "DELETE", `/events/${id}`)).status, 404);
	assert.equal(
		(await call(ME, "DELETE", `/events/${calendarEventId}`)).status,
		404,
	);
	assert.equal((await call(ME, "DELETE", "/events/nope")).status, 404);
	assert.equal((await call(ME, "DELETE", `/events/${id}`)).status, 200);
	const left = await db
		.select()
		.from(calendarEvents)
		.where(eq(calendarEvents.id, id));
	assert.equal(left.length, 0);
});

test("items: own figure, back to Moosa's, remove keeps calendar items away", {
	skip,
}, async () => {
	const ref = (await plan.readDayPlan(ME, TOMORROW, deps)).items.find(
		(i) => i.eventId === calendarEventId,
	);
	assert.ok(ref);
	let p = await plan.setPlanItem(ME, TOMORROW, ref.id, 4500, deps);
	assert.equal(p.items.find((i) => i.id === ref.id)?.expected.amount, "4500");
	p = await plan.setPlanItem(ME, TOMORROW, ref.id, null, deps);
	assert.equal(p.items.find((i) => i.id === ref.id)?.yours, false);
	p = await plan.removePlanItem(ME, TOMORROW, ref.id, deps);
	assert.ok(!p.items.some((i) => i.eventId === calendarEventId));
	const [kept] = await db
		.select({ active: planItems.active })
		.from(planItems)
		.where(eq(planItems.id, ref.id));
	assert.equal(kept?.active, false);
	// Someone else's item id is not found for them.
	await assert.rejects(
		plan.setPlanItem(OTHER, TOMORROW, ref.id, 1, deps),
		(e: Error) => e instanceof plan.PlanError && e.status === 404,
	);
});

test("spends and removing a Moosa-added event's item", { skip }, async () => {
	let p = await plan.addPlanSpend(
		ME,
		TOMORROW,
		{ title: "Lunch out", expected: 2500 },
		deps,
	);
	const spend = p.items.find((i) => i.title === "Lunch out");
	assert.equal(spend?.eventId, null);
	assert.equal(spend?.source, "you");
	assert.equal(spend?.startMin, null);
	const yoga = p.items.find((i) => i.title === "Yoga");
	assert.ok(yoga?.eventId);
	p = await plan.removePlanItem(ME, TOMORROW, yoga.id, deps);
	assert.ok(!p.items.some((i) => i.title === "Yoga"));
	const gone = await db
		.select()
		.from(calendarEvents)
		.where(and(eq(calendarEvents.id, yoga.eventId as string)));
	assert.equal(gone.length, 0);
	p = await plan.removePlanItem(ME, TOMORROW, spend?.id as string, deps);
	assert.ok(!p.items.some((i) => i.title === "Lunch out"));
});

test("writes: past days and stale suggestions are refused", {
	skip,
}, async () => {
	await assert.rejects(
		plan.setDayPlan(ME, "2026-12-01", deps),
		(e: Error) => e instanceof plan.PlanError && e.status === 400,
	);
	await assert.rejects(
		plan.answerSuggestion(
			ME,
			TOMORROW,
			{ id: "lower:nope", answer: "accepted" },
			deps,
		),
		(e: Error) => e instanceof plan.PlanError && e.status === 409,
	);
	const set = await plan.setDayPlan(ME, "2026-12-08", deps);
	assert.equal(set.set, true);
	// Idempotent.
	assert.equal((await plan.setDayPlan(ME, "2026-12-08", deps)).set, true);
});

test("Do it on pack lunch: added at 0, the rest drops, asked once", {
	skip,
}, async () => {
	const { goals } = await import("@moosa/db");
	await db.insert(goals).values({
		userId: OTHER,
		type: "limit",
		originalWords: "Max 20 000 Ft a week eating out",
		details: {
			subject: "eating out",
			cap: { amount: "20000", currency: "HUF" },
			period: "week",
		},
	});
	await db.insert(transactions).values(
		["2026-12-01", "2026-12-02", "2026-12-03"].map((d) => ({
			userId: OTHER,
			amount: "3000",
			currency: "HUF",
			merchantRaw: "WOLT",
			merchantName: "Wolt",
			category: "delivery",
			occurredAt: new Date(`${d}T11:30:00Z`),
			source: "manual" as const,
		})),
	);
	await db.insert(calendarEvents).values({
		userId: OTHER,
		kind: "class",
		title: "Workshop",
		startsAt: new Date("2026-12-09T08:00:00Z"),
		endsAt: new Date("2026-12-09T13:00:00Z"),
		source: "device",
	});
	const before = await plan.readDayPlan(OTHER, "2026-12-09", deps);
	assert.equal(before.rest.amount, "3000");
	const s = before.suggestion;
	assert.equal(s?.action.type, "add");
	assert.equal(s?.saves.amount, "3000");
	assert.equal(s?.answer, null);
	assert.match(s?.text ?? "", /pack lunch/i);
	const after = await plan.answerSuggestion(
		OTHER,
		"2026-12-09",
		{ id: s?.id as string, answer: "accepted" },
		deps,
	);
	assert.equal(after.set, true);
	assert.equal(after.rest.amount, "0");
	assert.deepEqual(after.intentions, ["Pack lunch"]);
	assert.equal(after.suggestion?.answer, "accepted");
	assert.equal(
		after.items.find((i) => i.title === "Pack lunch")?.expected.amount,
		"0",
	);
	await assert.rejects(
		plan.answerSuggestion(
			OTHER,
			"2026-12-09",
			{ id: s?.id as string, answer: "skipped" },
			deps,
		),
		(e: Error) => e instanceof plan.PlanError && e.status === 409,
	);
});
