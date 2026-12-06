// The live balance against the local dev database. Skipped when it isn't
// running (`pnpm db:up`). Rows are for a throwaway user, removed afterwards.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

process.env.DATABASE_URL ??=
	"postgres://postgres:postgres@localhost:5433/moosa";
const { db, eq, moneyIn, sql, transactions, user } = await import("@moosa/db");
const { balanceFor, liveBalance, setBalance } = await import(
	"../src/lib/balance/store"
);

const online = await db.execute(sql`select 1`).then(
	() => true,
	() => false,
);
const skip = online ? false : "local database not running (pnpm db:up)";

const ME = `test-balance-${randomUUID()}`;
const T0 = new Date("2026-12-01T09:00:00Z");
const at = (h: number) => new Date(T0.getTime() + h * 3_600_000);

const spend = (
	amount: string,
	occurredAt: Date,
	source: "notification" | "manual" | "injected" = "notification",
) =>
	db.insert(transactions).values({
		userId: ME,
		amount,
		currency: "HUF",
		merchantRaw: "Test shop",
		occurredAt,
		source,
	});

before(async () => {
	if (!online) return;
	await db
		.insert(user)
		.values({ id: ME, name: "Test balance", email: `${ME}@example.test` });
});

after(async () => {
	if (online) await db.delete(user).where(eq(user.id, ME));
});

test("no anchor: balanceFor gives money null", { skip }, async () => {
	const b = await balanceFor(ME, T0);
	assert.equal(b.money, null);
	assert.equal(b.source, null);
	assert.equal(b.checkDue, false);
	assert.equal(await liveBalance(ME, T0), null);
});

test("anchor plus later purchases and money in is exact; cash and older rows do not move it", {
	skip,
}, async () => {
	const anchored = await setBalance(ME, 22488.36, "HUF", T0);
	assert.equal(anchored.money?.amount, "22488.36");
	assert.equal(anchored.source, "you");
	assert.equal(anchored.partial, false);

	// Before the anchor: ignored.
	await spend("9999.00", at(-5));
	// Cash after the anchor: ignored.
	await spend("777.00", at(1), "manual");
	// Real purchases after it.
	await spend("1250.50", at(2));
	await spend("-3000.00", at(3));
	await db.insert(moneyIn).values({
		userId: ME,
		refHash: `ref-${randomUUID()}`,
		amount: "5000.00",
		currency: "HUF",
		payerKey: "someone",
		occurredAt: at(4),
	});

	const live = await liveBalance(ME, at(10));
	assert.equal(live?.cents, 2248836 - 125050 - 300000 + 500000);
	assert.equal(live?.balance.money?.amount, "23237.86");
	assert.equal(live?.balance.money?.currency, "HUF");
});

test("checkDue: false now, true 15 days later", { skip }, async () => {
	assert.equal((await balanceFor(ME, at(10))).checkDue, false);
	assert.equal(
		(await balanceFor(ME, new Date(T0.getTime() + 15 * 86_400_000))).checkDue,
		true,
	);
});

test("setBalance again keeps the previous computed amount as counted", {
	skip,
}, async () => {
	const now = at(20);
	const b = await setBalance(ME, 20000, "HUF", now);
	assert.equal(b.money?.amount, "20000.00");
	const rows = await db.query.balanceAnchors.findMany({
		where: (a, { and, eq }) => and(eq(a.userId, ME), eq(a.source, "you")),
		orderBy: (a, { desc }) => [desc(a.at)],
	});
	assert.equal(rows.length, 2);
	assert.equal(rows[0]?.amount, "20000.00");
	assert.equal(rows[0]?.counted, "23237.86");
	// The old movements are before the new anchor: they no longer count.
	assert.equal((await liveBalance(ME, at(21)))?.cents, 2000000);
});
