// The Money feed against the local dev database (#267): the running balance
// walk, days, filters, detail and re-sorting. Skipped when the database isn't
// running (`pnpm db:up`). Rows are for a throwaway user, removed afterwards.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

process.env.DATABASE_URL ??=
	"postgres://postgres:postgres@localhost:5433/moosa";
const { db, eq, moneyIn, sql, transactions, user } = await import("@moosa/db");
const { setBalance } = await import("../src/lib/balance/store");
const { feedDetail, feedMonth, feedSearch, recategorise } = await import(
	"../src/lib/period/feed"
);

const online = await db.execute(sql`select 1`).then(
	() => true,
	() => false,
);
const skip = online ? false : "local database not running (pnpm db:up)";

const ME = `test-feed-${randomUUID()}`;
const TODAY = "2026-12-06";
const NOW = new Date("2026-12-06T18:00:00Z");
const MONTH = "2026-12";
const BALANCE = 100000;

const ids: Record<string, string> = {};

type Tx = {
	name: string;
	merchant: string;
	amount: string;
	at: string;
	category: string | null;
	source?: "notification" | "manual" | "bank";
};
const TXS: Tx[] = [
	{
		name: "wolt",
		merchant: "Wolt",
		amount: "4000.00",
		at: "2026-12-05T10:00:00Z",
		category: "food_delivery",
	},
	{
		name: "cash",
		merchant: "Street market",
		amount: "1500.00",
		at: "2026-12-05T12:00:00Z",
		category: "groceries",
		source: "manual",
	},
	{
		name: "lidl",
		merchant: "Lidl",
		amount: "9000.00",
		at: "2026-12-03T09:00:00Z",
		category: "groceries",
	},
	{
		name: "lidl2",
		merchant: "Lidl",
		amount: "2500.00",
		at: "2026-12-02T09:00:00Z",
		category: "coffee",
	},
	{
		name: "anna",
		merchant: "Nagy Anna",
		amount: "3000.00",
		at: "2026-12-02T15:00:00Z",
		category: null,
		source: "bank",
	},
];

before(async () => {
	if (!online) return;
	await db
		.insert(user)
		.values({ id: ME, name: "Test feed", email: `${ME}@example.test` });
	// Anchor in the past, so everything below counts after it.
	await setBalance(ME, 1, "HUF", new Date("2026-11-30T00:00:00Z"));
	for (const t of TXS) {
		const [row] = await db
			.insert(transactions)
			.values({
				userId: ME,
				amount: t.amount,
				currency: "HUF",
				merchantRaw: t.merchant,
				category: t.category,
				occurredAt: new Date(t.at),
				source: t.source ?? "notification",
			})
			.returning({ id: transactions.id });
		ids[t.name] = (row as { id: string }).id;
	}
	const [inc] = await db
		.insert(moneyIn)
		.values({
			userId: ME,
			refHash: `ref-${randomUUID()}`,
			amount: "20000.00",
			currency: "HUF",
			payerKey: "employer",
			occurredAt: new Date("2026-12-04T08:00:00Z"),
		})
		.returning({ id: moneyIn.id });
	ids.salary = (inc as { id: string }).id;
	// The balance the user typed, after everything above.
	await setBalance(ME, BALANCE, "HUF", NOW);
});

after(async () => {
	if (online) await db.delete(user).where(eq(user.id, ME));
});

const amount = (m: { amount: string } | null | undefined) =>
	m ? Number(m.amount) : null;

test("the month feed walks the balance back exactly", { skip }, async () => {
	const feed = await feedMonth(ME, MONTH, TODAY, NOW);
	assert.ok(feed.months.includes(MONTH));
	const dates = feed.days.map((d) => d.date);
	assert.deepEqual(dates, [...dates].sort().reverse());
	assert.deepEqual(dates, [
		"2026-12-05",
		"2026-12-04",
		"2026-12-03",
		"2026-12-02",
	]);

	const items = feed.days.flatMap((d) => d.items);
	assert.equal(items.length, 6);
	const times = items.map((i) => i.occurredAt);
	assert.deepEqual(times, [...times].sort().reverse());

	// Newest non-cash item first: Wolt (out 4 000), the balance is the typed one.
	const by = (id: string) => items.find((i) => i.id === id);
	const wolt = by(ids.wolt as string);
	const cash = by(ids.cash as string);
	const salary = by(ids.salary as string);
	const lidl = by(ids.lidl as string);
	const lidl2 = by(ids.lidl2 as string);
	const anna = by(ids.anna as string);
	assert.equal(amount(wolt?.balanceAfter), BALANCE);
	// Cash: no balance, and it did not move the walk.
	assert.equal(cash?.cash, true);
	assert.equal(cash?.balanceAfter, null);
	// Older item = newer's balance + newer's amount for out, minus for in.
	assert.equal(amount(salary?.balanceAfter), BALANCE + 4000);
	assert.equal(amount(lidl?.balanceAfter), BALANCE + 4000 - 20000);
	assert.equal(amount(anna?.balanceAfter), BALANCE + 4000 - 20000 + 9000);
	assert.equal(
		amount(lidl2?.balanceAfter),
		BALANCE + 4000 - 20000 + 9000 + 3000,
	);
	assert.equal(wolt?.kind, "out");
	assert.equal(salary?.kind, "in");
});

test("a day's balance and net skip cash", { skip }, async () => {
	const feed = await feedMonth(ME, MONTH, TODAY, NOW);
	const day = (d: string) => feed.days.find((x) => x.date === d);
	const d5 = day("2026-12-05");
	assert.equal(d5?.items.length, 2);
	// Newest non-cash item of the day is Wolt.
	assert.equal(amount(d5?.balance), BALANCE);
	// Net: only Wolt, -4 000 (cash left out).
	assert.equal(d5?.net.amount, "-4000.00");
	assert.equal(day("2026-12-04")?.net.amount, "20000.00");
	assert.equal(day("2026-12-03")?.net.amount, "-9000.00");
	const d2 = day("2026-12-02");
	assert.equal(d2?.net.amount, "-5500.00");
	assert.equal(amount(d2?.balance), BALANCE + 4000 - 20000 + 9000);
});

test("month totals count money in and out", { skip }, async () => {
	const feed = await feedMonth(ME, MONTH, TODAY, NOW);
	assert.equal(amount(feed.in), 20000);
	// 4 000 + 1 500 (cash still was spent) + 9 000 + 2 500 + 3 000.
	assert.equal(amount(feed.out), 20000);
});

test("logos for known shops, initials for people", { skip }, async () => {
	const feed = await feedMonth(ME, MONTH, TODAY, NOW);
	const items = feed.days.flatMap((d) => d.items);
	const wolt = items.find((i) => i.id === ids.wolt);
	assert.equal(wolt?.logo, "wolt.com");
	const anna = items.find((i) => i.id === ids.anna);
	assert.equal(anna?.person, true);
	assert.equal(anna?.logo, null);
	assert.equal(anna?.initials, "NA");
});

test("search by title, by amount digits, and by filter", { skip }, async () => {
	const lidl = await feedSearch(ME, { q: "lidl" }, TODAY, NOW);
	assert.equal(lidl.count, 2);
	assert.equal(amount(lidl.total), 11500);

	const byAmount = await feedSearch(ME, { q: "9000" }, TODAY, NOW);
	assert.equal(byAmount.count, 1);
	assert.equal(byAmount.days[0]?.items[0]?.id, ids.lidl);

	const none = await feedSearch(ME, { q: "zzzzqq" }, TODAY, NOW);
	assert.equal(none.count, 0);
	assert.equal(none.total, null);

	const money_in = await feedSearch(ME, { filter: "in" }, TODAY, NOW);
	assert.equal(money_in.count, 1);
	assert.equal(money_in.days[0]?.items[0]?.id, ids.salary);

	const bills = await feedSearch(ME, { filter: "bills" }, TODAY, NOW);
	assert.equal(bills.count, 0);

	const biggest = await feedSearch(
		ME,
		{ filter: "biggest", month: MONTH },
		TODAY,
		NOW,
	);
	const got = biggest.days.flatMap((d) => d.items);
	// Every purchase except the friend's payment; never money in.
	assert.ok(got.length >= 1);
	assert.ok(got.every((i) => i.kind === "out" && !i.person));
	assert.ok(got.some((i) => i.id === ids.lidl));
});

test("detail gives the item, the rest of its day, and no note", {
	skip,
}, async () => {
	const d = await feedDetail(ME, ids.wolt as string, TODAY, NOW);
	assert.ok(d);
	assert.equal(d.item.id, ids.wolt);
	assert.equal(amount(d.item.balanceAfter), BALANCE);
	assert.deepEqual(
		d.sameDay.map((i) => i.id),
		[ids.cash],
	);
	assert.equal(d.note, null);
	assert.equal(d.canRecategorise, true);

	const inc = await feedDetail(ME, ids.salary as string, TODAY, NOW);
	assert.equal(inc?.canRecategorise, false);
	assert.equal(await feedDetail(ME, randomUUID(), TODAY, NOW), null);
});

const categoryOf = async (id: string) =>
	(
		await db.query.transactions.findFirst({
			columns: { category: true },
			where: (t, { eq }) => eq(t.id, id),
		})
	)?.category;

test("recategorise: one row, then every row at the shop", {
	skip,
}, async () => {
	assert.equal(
		await recategorise(ME, ids.lidl as string, "fast_food", "one"),
		true,
	);
	assert.equal(await categoryOf(ids.lidl as string), "fast_food");
	assert.equal(await categoryOf(ids.lidl2 as string), "coffee");
	assert.equal(await categoryOf(ids.wolt as string), "food_delivery");

	assert.equal(
		await recategorise(ME, ids.lidl as string, "shopping", "shop"),
		true,
	);
	assert.equal(await categoryOf(ids.lidl as string), "shopping");
	assert.equal(await categoryOf(ids.lidl2 as string), "shopping");
	assert.equal(await categoryOf(ids.wolt as string), "food_delivery");

	assert.equal(await recategorise(ME, randomUUID(), "shopping", "one"), false);
});
