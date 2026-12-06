// Trips and buckets (#269) against the local dev database, on the seeded
// v2 persona. Skipped when the database or the trip tables aren't there.
// Rows are for throwaway users.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { tripSchema } from "@moosa/shared";

process.env.DATABASE_URL ??=
	"postgres://postgres:postgres@localhost:5433/moosa";
const { and, db, eq, goals, paymentPurposes, seedUser, sql, user } =
	await import("@moosa/db");
const svc = await import("../../src/lib/trips/service");
const { DEMO_BALANCE } = await import("../../src/lib/demo-seed");
const { setBalance } = await import("../../src/lib/balance/store");
const { tripsRoute } = await import("../../src/routes/trips");

const online = await db.execute(sql`select 1 from trip_matches limit 1`).then(
	() => true,
	() => false,
);
const skip = online ? false : "local database or trip tables not there";

const ME = `test-trips-${randomUUID()}`;
const OTHER = `test-trips-${randomUUID()}`;
// Sunday 6 December 2026, 10:00 in Budapest.
const now = new Date("2026-12-06T09:00:00Z");
const offline = { isLive: () => false };

before(async () => {
	if (!online) return;
	await db.insert(user).values([
		{ id: ME, name: "Trips test", email: `${ME}@example.test` },
		{ id: OTHER, name: "Trips other", email: `${OTHER}@example.test` },
	]);
	await seedUser(ME, now, "v2");
	await setBalance(ME, DEMO_BALANCE, "HUF", now);
});

after(async () => {
	if (online) {
		await db.delete(user).where(eq(user.id, ME));
		await db.delete(user).where(eq(user.id, OTHER));
	}
	await (db.$client as { end: () => Promise<void> }).end();
});

test("the persona has a ski weekend ahead with its bucket, and Balaton behind", {
	skip,
}, async () => {
	const list = await svc.listTrips(ME, now);
	assert.deepEqual(
		list.map((t) => [t.title, t.phase]),
		[
			["Skiing in Jasná", "ahead"],
			["Balaton weekend", "after"],
		],
	);
	const ski = list[0];
	assert.equal(ski?.forecast, 86_000);
	assert.equal(ski?.from, "2027-02-12");
	assert.equal(ski?.daysAway, 68);
	assert.equal(ski?.bucket?.putAside, 12_000);
	assert.equal(ski?.bucket?.onTrack, true);
	assert.equal(ski?.bucket?.perDay, 1_100);
});

test("the ski trip shows what it does to the month", { skip }, async () => {
	const [ski] = await svc.listTrips(ME, now);
	const trip = tripSchema.parse(await svc.readTrip(ME, ski?.id as string, now));
	assert.equal(trip.bucketOffer, null, "the bucket is started already");
	assert.ok(trip.month, "the persona has a balance");
	assert.ok(trip.month.before > trip.month.after, JSON.stringify(trip.month));
	assert.deepEqual(
		trip.month.goals.map((g) => g.words),
		["Japan trip next summer"],
	);
	assert.equal(trip.actual, null);
});

test("Balaton: forecast against actual and the line Moosa learned", {
	skip,
}, async () => {
	const list = await svc.listTrips(ME, now);
	const id = list.find((t) => t.title === "Balaton weekend")?.id as string;
	const trip = tripSchema.parse(await svc.readTrip(ME, id, now));
	assert.deepEqual(
		trip.actual?.map((a) => [a.key, a.forecast, a.actual]),
		[
			["travel", 9_000, 11_960],
			["stay", 14_000, 18_000],
			["food", 10_000, 16_300],
			["extras", 8_000, 5_500],
		],
	);
	assert.equal(
		trip.learned,
		"Food ran 6 300 Ft over. Moosa plans for it next trip.",
	);
	assert.equal(trip.spent, 51_760);
	assert.ok(trip.purchases.some((p) => p.title === "Balaton house, my share"));
	// The matched purchases total up in the trip's payment group (#234).
	const grouped = await db
		.select({ id: paymentPurposes.id })
		.from(paymentPurposes)
		.where(
			and(
				eq(paymentPurposes.userId, ME),
				sql`${paymentPurposes.groupId} is not null`,
			),
		);
	assert.ok(grouped.length >= 8, `grouped ${grouped.length}`);
});

test("a new ski trip learns from Balaton, and the bucket is a saving goal", {
	skip,
}, async () => {
	const trip = await svc.createTrip(
		ME,
		{ title: "Síelés Ausztriában", from: "2027-03-05", to: "2027-03-07" },
		now,
		offline,
	);
	assert.equal(trip.kind, "ski");
	assert.equal(trip.phase, "ahead");
	const food = trip.lines.find((l) => l.key === "food");
	assert.match(food?.basis ?? "", /raised from your last trips/);
	assert.ok(trip.bucketOffer && trip.bucketOffer.perDay > 0);

	const before = trip.month?.after;
	const started = await svc.startBucket(ME, trip.id, now);
	assert.ok(started.bucket);
	assert.equal(started.bucket?.target, trip.forecast);
	assert.equal(started.bucketOffer, null);
	// The same month effect whether offered or started: safe to spend counts it now.
	assert.equal(started.month?.after, before);
	const goal = await db.query.goals.findFirst({
		where: eq(goals.id, started.bucket?.goalId as string),
	});
	assert.equal(goal?.type, "save_toward");
	assert.equal(
		(goal?.details as { by?: string } | undefined)?.by,
		"2027-03-05",
	);

	const edited = await svc.setLine(ME, trip.id, "stay", 40_000, now);
	assert.equal(edited.lines.find((l) => l.key === "stay")?.edited, true);
	assert.equal(
		edited.bucket?.target,
		edited.forecast,
		"the bucket follows the forecast",
	);

	const aside = await svc.putAside(ME, trip.id, 3_000, now);
	assert.equal(aside.bucket?.putAside, 3_000);

	await svc.removeTrip(ME, trip.id);
	const gone = await db.query.goals.findFirst({
		where: eq(goals.id, started.bucket?.goalId as string),
	});
	assert.equal(gone, undefined, "the bucket goes with the trip");
});

test("'Not the trip' takes a purchase out", { skip }, async () => {
	const list = await svc.listTrips(ME, now);
	const id = list.find((t) => t.title === "Balaton weekend")?.id as string;
	const trip = await svc.readTrip(ME, id, now);
	const pub = trip.purchases.find((p) => p.title === "Vitorlás bérlés");
	assert.ok(pub);
	const out = await svc.answerMatch(ME, id, pub.id, "out", now);
	assert.equal(out.spent, trip.spent - 4_000);
	const back = await svc.answerMatch(ME, id, pub.id, "in", now);
	assert.equal(back.spent, trip.spent);
});

test("routes: someone else's trip is not found, bad dates are refused", {
	skip,
}, async () => {
	const [ski] = await svc.listTrips(ME, now);
	const app = (who: string) =>
		tripsRoute(undefined, async (h) => (h.get("x-anon") ? undefined : who));
	const res = await app(OTHER).request(`/${ski?.id}`);
	assert.equal(res.status, 404);
	const anon = await app(ME).request("/", { headers: { "x-anon": "1" } });
	assert.equal(anon.status, 401);
	const bad = await app(ME).request("/", {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({
			title: "Long",
			from: "2027-03-01",
			to: "2027-02-01",
		}),
	});
	assert.equal(bad.status, 400);
});

test("a payment put in the trip's group counts at any date (#234 picker)", {
	skip,
}, async () => {
	const { setPurpose } = await import("../../src/lib/money/payments");
	const { transactions } = await import("@moosa/db");
	const [ski] = await svc.listTrips(ME, now);
	const id = ski?.id as string;
	const [prepaid] = await db
		.insert(transactions)
		.values({
			userId: ME,
			amount: "24000.00",
			currency: "HUF",
			merchantRaw: "BOOKING.COM",
			merchantName: "Booking.com",
			category: "other",
			occurredAt: new Date("2026-12-03T10:00:00Z"),
			source: "bank",
		})
		.returning({ id: transactions.id });
	const tx = prepaid?.id as string;
	await setPurpose(ME, "out", tx, { group: "Skiing in Jasná" });
	const trip = await svc.readTrip(ME, id, now);
	const linked = trip.purchases.find((p) => p.id === tx);
	assert.equal(linked?.line, "stay");
	assert.equal(linked?.auto, false);
	assert.ok(!trip.asks.some((p) => p.id === tx));
	const out = await svc.answerMatch(ME, id, tx, "out", now);
	assert.ok(!out.purchases.some((p) => p.id === tx));
	const purpose = await db.query.paymentPurposes.findFirst({
		where: eq(paymentPurposes.transactionId, tx),
	});
	assert.equal(purpose?.groupId ?? null, null, "taken out of the group too");
});
