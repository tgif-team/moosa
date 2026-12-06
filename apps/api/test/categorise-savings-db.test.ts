import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

process.env.DATABASE_URL ??=
	"postgres://postgres:postgres@localhost:5433/moosa";
const { db, eq, goals, sql, transactions, user } = await import("@moosa/db");
const { savingDestinations, setSavingGoal } = await import(
	"../src/lib/categorise/savings"
);
const { keyOf } = await import("../src/lib/categorise/names");

const online = await db.execute(sql`select 1`).then(
	() => true,
	() => false,
);
const skip = online ? false : "local database not running (pnpm db:up)";

const ME = `test-saving-${randomUUID()}`;
const ids: string[] = [];

before(async () => {
	if (!online) return;
	await db
		.insert(user)
		.values({ id: ME, name: "Saving test", email: `${ME}@example.test` });
	const rows = await db
		.insert(goals)
		.values([
			{
				userId: ME,
				type: "save_toward",
				originalWords: "ski",
				details: {
					target: { amount: "200000", currency: "HUF" },
					by: "2027-12-31",
				},
			},
			{
				userId: ME,
				type: "save_toward",
				originalWords: "laptop",
				details: {
					target: { amount: "300000", currency: "HUF" },
					by: "2027-12-31",
				},
			},
			{
				userId: ME,
				type: "limit",
				originalWords: "less delivery",
				details: {
					subject: "delivery",
					period: "week",
					cap: { amount: "10000", currency: "HUF" },
				},
			},
		])
		.returning({ id: goals.id, type: goals.type });
	ids.push(...rows.map((r) => r.id));
	await db.insert(transactions).values({
		userId: ME,
		amount: "5000",
		currency: "HUF",
		merchantRaw: "Revolut Vault Ski",
		merchantName: "Ski vault",
		category: "saved",
		occurredAt: new Date(),
		source: "bank",
	});
});

after(async () => {
	if (online) await db.delete(user).where(eq(user.id, ME));
	await (db.$client as { end: () => Promise<void> }).end();
});

test("setSavingGoal accepts only the user's saving goals and upserts", {
	skip,
}, async () => {
	const [ski, laptop, limit] = ids as [string, string, string];
	assert.equal(await setSavingGoal(ME, "k", limit), false);
	assert.equal(await setSavingGoal(ME, "k", randomUUID()), false);
	assert.equal(await setSavingGoal(ME, "k", ski), true);
	assert.equal(await setSavingGoal(ME, "k", laptop), true);
});

test("a vault with two saving goals asks until it is mapped", {
	skip,
}, async () => {
	const key = keyOf({
		merchantName: "Ski vault",
		merchantRaw: "Revolut Vault Ski",
	});
	const before = (await savingDestinations(ME)).find((d) => d.key === key);
	assert.equal(before?.ask, true);
	assert.equal(before?.goalId, null);
	assert.equal(before?.saved.amount, "5000.00");
	const ski = ids[0] as string;
	assert.equal(await setSavingGoal(ME, key, ski), true);
	const after = (await savingDestinations(ME)).find((d) => d.key === key);
	assert.equal(after?.ask, false);
	assert.equal(after?.goalId, ski);
});
