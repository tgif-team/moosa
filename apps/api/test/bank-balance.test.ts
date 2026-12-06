// #307: the live balance taken from the bank on every sync, against the local
// dev database. Skipped when it isn't running (`pnpm db:up`). Throwaway users,
// removed afterwards.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

process.env.DATABASE_URL ??=
	"postgres://postgres:postgres@localhost:5433/moosa";
const { bankEntries, db, eq, inArray, moneyIn, sql, transactions, user } =
	await import("@moosa/db");
const { saveSession, syncConnection } = await import("../src/lib/bank/store");
const { liveBalance, readAccountBalance, setBalance } = await import(
	"../src/lib/balance/store"
);
const { feedMonth } = await import("../src/lib/period/feed");
const { localDay } = await import("../src/lib/import/values");

import type {
	BankClient,
	EbBalance,
	EbSession,
	EbTransaction,
} from "../src/lib/bank/client";

const online = await db.execute(sql`select 1`).then(
	() => true,
	() => false,
);
const skip = online ? false : "local database not running (pnpm db:up)";

const users: string[] = [];
async function newUser(tag: string) {
	const id = `test-bank-balance-${tag}-${randomUUID()}`;
	users.push(id);
	await db
		.insert(user)
		.values({ id, name: "Bank balance test", email: `${id}@example.test` });
	return id;
}

before(() => {});
after(async () => {
	if (online && users.length)
		await db.delete(user).where(inArray(user.id, users));
	await (db.$client as { end: () => Promise<void> }).end();
});

const DAY = 86_400_000;
const NOW = new Date();
const today = localDay(NOW);
const yesterday = localDay(new Date(NOW.getTime() - DAY));

const session = (
	accounts: { uid: string; kind?: string; currency?: string }[],
): EbSession =>
	({
		session_id: `s-${randomUUID()}`,
		access: { valid_until: new Date(NOW.getTime() + 30 * DAY).toISOString() },
		accounts: accounts.map((a) => ({
			uid: a.uid,
			currency: a.currency ?? "HUF",
			identification_hash: `hash-${a.uid}`,
			cash_account_type: a.kind ?? null,
		})),
	}) as EbSession;

const spent = (
	amount: string,
	day: string,
	shop: string,
	afterBalance?: string,
): EbTransaction => ({
	entry_reference: `ref-${shop}-${day}-${amount}`,
	transaction_amount: { amount, currency: "HUF" },
	credit_debit_indicator: "DBIT",
	status: "BOOK",
	transaction_date: day,
	booking_date: day,
	creditor: { name: shop },
	...(afterBalance && {
		balance_after_transaction: { amount: afterBalance, currency: "HUF" },
	}),
});

const itav = (amount: string): EbBalance[] => [
	// The order a bank might send them in: the pick is by type, not position.
	{ balance_amount: { amount: "1.00", currency: "HUF" }, balance_type: "OPBD" },
	{ balance_amount: { amount, currency: "HUF" }, balance_type: "ITAV" },
];

/** A fake bank: transactions and balances per account uid. */
function bank(
	byUid: Record<string, { entries: EbTransaction[]; balances?: EbBalance[] }>,
	{ withBalances = true } = {},
): BankClient {
	return {
		transactions: async (uid: string) => byUid[uid]?.entries ?? [],
		...(withBalances && {
			balances: async (uid: string) => byUid[uid]?.balances ?? [],
		}),
	} as unknown as BankClient;
}

test("a bank that gives a balance: kept on sync, live balance from it, balance after each entry stored", {
	skip,
}, async () => {
	const me = await newUser("gives");
	const row = await saveSession(
		me,
		"Test Bank A",
		"HU",
		session([{ uid: "a1", kind: "CACC" }]),
	);
	const client = bank({
		a1: {
			entries: [
				spent("1250.00", yesterday, "Lidl Budapest", "84236.00"),
				{
					entry_reference: "salary-1",
					transaction_amount: { amount: "150000.00", currency: "HUF" },
					credit_debit_indicator: "CRDT",
					status: "BOOK",
					booking_date: yesterday,
					debtor: { name: "Acme Kft" },
					remittance_information: ["salary"],
					balance_after_transaction: { amount: "85486.00", currency: "HUF" },
				},
			],
			balances: itav("84236.00"),
		},
	});
	await syncConnection(client, row, { now: NOW });

	const live = await liveBalance(me, NOW);
	assert.equal(live?.balance.source, "bank");
	assert.equal(live?.balance.money?.amount, "84236.00");
	assert.equal(live?.balance.checkDue, false);

	const account = await db.query.bankAccounts.findFirst({
		where: (a, { eq }) => eq(a.connectionId, row.id),
	});
	assert.equal(account?.kind, "CACC");
	const entries = await db
		.select({ after: bankEntries.balanceAfter })
		.from(bankEntries)
		.where(eq(bankEntries.accountId, account?.id as string));
	assert.deepEqual(
		entries.map((e) => e.after),
		["84236.00"],
	);
	const ins = await db
		.select({ after: moneyIn.balanceAfter })
		.from(moneyIn)
		.where(eq(moneyIn.userId, me));
	assert.deepEqual(
		ins.map((i) => i.after),
		["85486.00"],
	);
});

test("a bank that gives no balance: the user's own number stays, and syncs still work", {
	skip,
}, async () => {
	const me = await newUser("none");
	const row = await saveSession(
		me,
		"Test Bank B",
		"HU",
		session([{ uid: "b1", kind: "CACC" }]),
	);
	// One bank has no balances endpoint at all, the other answers with nothing.
	await syncConnection(
		bank(
			{ b1: { entries: [spent("500.00", yesterday, "Spar")] } },
			{
				withBalances: false,
			},
		),
		row,
		{ now: NOW },
	);
	assert.equal(await liveBalance(me, NOW), null, "nothing until the user says");
	await syncConnection(
		bank({
			b1: { entries: [spent("500.00", yesterday, "Spar")], balances: [] },
		}),
		row,
		{ now: new Date(NOW.getTime() + 1000) },
	);
	assert.equal(await liveBalance(me, NOW), null);

	await setBalance(me, 40000, "HUF", NOW);
	const live = await liveBalance(me, new Date(NOW.getTime() + 2000));
	assert.equal(live?.balance.source, "you");
	assert.equal(live?.balance.money?.amount, "40000.00");
	const stored = await db
		.select({ id: transactions.id })
		.from(transactions)
		.where(eq(transactions.userId, me));
	assert.equal(stored.length, 1, "the purchase came in once");
});

test("a typed number newer than the bank's read wins until the bank is read again", {
	skip,
}, async () => {
	const me = await newUser("newer");
	const row = await saveSession(
		me,
		"Test Bank C",
		"HU",
		session([{ uid: "c1", kind: "CACC" }]),
	);
	const account = await db.query.bankAccounts.findFirst({
		where: (a, { eq }) => eq(a.connectionId, row.id),
	});
	const client = bank({ c1: { entries: [], balances: itav("70000.00") } });
	const t0 = new Date(NOW.getTime() - 60 * 60_000);
	await readAccountBalance(client, me, account?.id as string, "c1", {
		now: t0,
	});
	assert.equal((await liveBalance(me, t0))?.balance.source, "bank");

	// The user corrects it ten minutes later: theirs is newer.
	const t1 = new Date(t0.getTime() + 10 * 60_000);
	await setBalance(me, 65000, "HUF", t1);
	const mine = await liveBalance(me, t1);
	assert.equal(mine?.balance.source, "you");
	assert.equal(mine?.balance.money?.amount, "65000.00");

	// The next read of the bank is newer again: the bank wins.
	const t2 = new Date(t1.getTime() + 10 * 60_000);
	await readAccountBalance(client, me, account?.id as string, "c1", {
		now: t2,
	});
	const back = await liveBalance(me, t2);
	assert.equal(back?.balance.source, "bank");
	assert.equal(back?.balance.money?.amount, "70000.00");
});

test("several accounts: current accounts are summed, savings, loans and cards left out", {
	skip,
}, async () => {
	const me = await newUser("several");
	const row = await saveSession(
		me,
		"Test Bank D",
		"HU",
		session([
			{ uid: "d1", kind: "CACC" },
			{ uid: "d2", kind: "CACC" },
			{ uid: "d3", kind: "SVGS" },
			{ uid: "d4", kind: "CARD" },
			// A bank that doesn't say what the account is: counted.
			{ uid: "d5" },
		]),
	);
	await syncConnection(
		bank({
			d1: { entries: [], balances: itav("10000.00") },
			d2: { entries: [], balances: itav("2500.50") },
			d3: { entries: [], balances: itav("500000.00") },
			d4: { entries: [], balances: itav("300000.00") },
			d5: { entries: [], balances: itav("99.50") },
		}),
		row,
		{ now: NOW },
	);
	const live = await liveBalance(me, NOW);
	assert.equal(live?.balance.source, "bank");
	assert.equal(live?.balance.money?.amount, "12600.00");
	assert.equal(live?.balance.accounts.length, 3);
	assert.equal(live?.accountIds.length, 3);
});

test("the running balance across a sync: a purchase seen first is counted once, the feed uses the bank's figures", {
	skip,
}, async () => {
	const me = await newUser("running");
	const row = await saveSession(
		me,
		"Test Bank E",
		"HU",
		session([{ uid: "e1", kind: "CACC" }]),
	);
	const t0 = new Date(NOW.getTime() - 20 * 60_000);
	// The bank's figure after Lidl is 500 more than Moosa's own walk back would
	// give (a top-up Moosa leaves out of money in): the bank's number wins.
	const older = spent("1000.00", yesterday, "Lidl Budapest", "50500.00");
	await syncConnection(
		bank({ e1: { entries: [older], balances: itav("50000.00") } }),
		row,
		{ now: t0 },
	);
	assert.equal((await liveBalance(me, t0))?.cents, 5_000_000);

	// A purchase Moosa sees before the bank does (a notification).
	await db.insert(transactions).values({
		userId: me,
		amount: "2000.00",
		currency: "HUF",
		merchantRaw: "Spar Budapest",
		merchantName: "Spar",
		occurredAt: new Date(t0.getTime() + 5 * 60_000),
		source: "notification",
	});
	assert.equal(
		(await liveBalance(me, new Date(t0.getTime() + 6 * 60_000)))?.cents,
		4_800_000,
		"it moves the balance right away",
	);

	// The bank books it; its balance now has it in. It must not count twice.
	const fresh = await db.query.bankConnections.findFirst({
		where: (c, { eq }) => eq(c.id, row.id),
	});
	assert.ok(fresh);
	await syncConnection(
		bank({
			e1: {
				entries: [older, spent("2000.00", today, "Spar Budapest", "48000.00")],
				balances: itav("48000.00"),
			},
		}),
		fresh,
		{ now: NOW },
	);
	const live = await liveBalance(me, NOW);
	assert.equal(live?.balance.source, "bank");
	assert.equal(live?.cents, 4_800_000);
	const stored = await db
		.select({ id: transactions.id })
		.from(transactions)
		.where(eq(transactions.userId, me));
	assert.equal(stored.length, 2, "the notification and the bank row are one");

	// The feed: each row ends on the bank's own figure.
	const month = await feedMonth(me, today.slice(0, 7), today, NOW);
	const items = month.days.flatMap((d) => d.items);
	const after = (title: string) =>
		items.find((i) => i.title.includes(title))?.balanceAfter?.amount;
	assert.equal(after("Spar"), "48000.00");
	if (yesterday.slice(0, 7) === today.slice(0, 7))
		assert.equal(after("Lidl"), "50500.00");
});
