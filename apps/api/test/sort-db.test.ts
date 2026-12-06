import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, test } from "node:test";

process.env.DATABASE_URL ??=
	"postgres://postgres:postgres@localhost:5433/moosa";
const {
	counterpartyLabels,
	db,
	eq,
	inArray,
	moneyIn,
	paymentGroups,
	sql,
	transactions,
	user,
} = await import("@moosa/db");
const { toSortFor } = await import("../src/lib/money/to-sort");
const { historyFor } = await import("../src/lib/money/history");
const { setPurpose } = await import("../src/lib/money/payments");
const { recategorise, feedSearch } = await import("../src/lib/period/feed");
const { keyOf } = await import("../src/lib/categorise/names");

const online = await db.execute(sql`select 1`).then(
	() => true,
	() => false,
);
const skip = online ? false : "local database not running (pnpm db:up)";

const ME = `test-sort-${randomUUID()}`;
const [UBER, PERSON1, PERSON2, SHOP1, SHOP2] = Array.from({ length: 5 }, () =>
	randomUUID(),
);
const DAY = "2026-12-03";
const at = new Date(`${DAY}T10:00:00Z`);

const purchase = (
	id: string,
	merchantRaw: string,
	category: string | null,
	amount = "-4000",
) => ({
	id,
	userId: ME,
	amount,
	currency: "HUF",
	merchantRaw,
	merchantName: null,
	category,
	occurredAt: at,
	source: "bank" as const,
});

before(async () => {
	if (!online) return;
	await db
		.insert(user)
		.values({ id: ME, name: "Sort test", email: `${ME}@example.test` });
});

beforeEach(async () => {
	if (!online) return;
	await db.delete(transactions).where(eq(transactions.userId, ME));
	await db.delete(moneyIn).where(eq(moneyIn.userId, ME));
	await db.delete(counterpartyLabels).where(eq(counterpartyLabels.userId, ME));
	await db.delete(paymentGroups).where(eq(paymentGroups.userId, ME));
	await db
		.insert(transactions)
		.values([
			purchase(UBER, "Uber Trip Help.Uber.Com", "other"),
			purchase(PERSON1, "Balogh Brendon", "transfer", "-140000"),
			purchase(PERSON2, "Balogh Brendon", "transfer", "-9000"),
			purchase(SHOP1, "Spar Market 412", "groceries"),
			purchase(SHOP2, "Spar Market 412", "groceries"),
		]);
	await db.insert(moneyIn).values({
		id: randomUUID(),
		userId: ME,
		refHash: `ref-${randomUUID()}`,
		amount: "20000",
		currency: "HUF",
		payerName: "Balogh Brendon",
		payerKey: keyOf({ merchantName: null, merchantRaw: "Balogh Brendon" }),
		category: null,
		occurredAt: at,
	});
});

after(async () => {
	if (online) await db.delete(user).where(eq(user.id, ME));
	await (db.$client as { end: () => Promise<void> }).end();
});

const categoryOf = async (id: string) =>
	(
		await db
			.select({ c: transactions.category })
			.from(transactions)
			.where(eq(transactions.id, id))
	)[0]?.c;

test("Uber in Other is filed as transport by its name; unexplained people wait", {
	skip,
}, async () => {
	const out = await toSortFor(ME, DAY, DAY);
	assert.equal(await categoryOf(UBER), "transport");
	assert.deepEqual(
		out.items.map((i) => i.id).sort(),
		[PERSON1, PERSON2].sort(),
	);
	assert.equal(out.people, 2);
	assert.equal(out.items[0]?.suggestion, null);
	assert.equal(out.total?.amount, "149000.00");
});

test("a payment's own answer takes it off the list and shows its group", {
	skip,
}, async () => {
	await setPurpose(ME, "out", PERSON1, {
		category: "entertainment",
		group: "Skiing",
	});
	const out = await toSortFor(ME, DAY, DAY);
	assert.deepEqual(
		out.items.map((i) => i.id),
		[PERSON2],
	);
	// 9 000 is far from 140 000, so that answer is not suggested for it.
	assert.equal(out.items[0]?.suggestion, null);
	const feed = await feedSearch(
		ME,
		{ from: DAY, to: DAY, category: "entertainment" },
		DAY,
	);
	const row = feed.days.flatMap((d) => d.items).find((i) => i.id === PERSON1);
	assert.equal(row?.group?.name, "Skiing");
});

test("'Always for' the shop never moves a payment sorted one by one", {
	skip,
}, async () => {
	await setPurpose(ME, "out", SHOP1, { category: "shopping" });
	await recategorise(ME, SHOP2, "restaurant", "shop");
	const rows = await db
		.select({ id: transactions.id, c: transactions.category })
		.from(transactions)
		.where(inArray(transactions.id, [SHOP1, SHOP2]));
	const by = new Map(rows.map((r) => [r.id, r.c]));
	assert.equal(by.get(SHOP1), "shopping");
	assert.equal(by.get(SHOP2), "restaurant");
});

test("the Other list shows purchases with no category too", {
	skip,
}, async () => {
	await db
		.update(transactions)
		.set({ category: null, merchantRaw: "Kis Kft 9" })
		.where(eq(transactions.id, SHOP1));
	const feed = await feedSearch(
		ME,
		{ from: DAY, to: DAY, category: "other" },
		DAY,
	);
	const ids = feed.days.flatMap((d) => d.items).map((i) => i.id);
	assert.ok(ids.includes(SHOP1));
});

test("history with a person counts both ways", { skip }, async () => {
	const key = keyOf({ merchantName: null, merchantRaw: "Balogh Brendon" });
	const h = await historyFor(ME, key, DAY);
	assert.ok(h);
	assert.equal(h.person, true);
	assert.equal(h.out?.count, 2);
	assert.equal(h.out?.total.amount, "149000.00");
	assert.equal(h.in?.total.amount, "20000.00");
	assert.equal(h.rows.length, 3);
});
