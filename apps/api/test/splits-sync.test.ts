import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

process.env.DATABASE_URL ??=
	"postgres://postgres:postgres@localhost:5433/moosa";
const {
	bankAccounts,
	bankConnections,
	bankEntries,
	db,
	eq,
	sql,
	transactionFlags,
	transactions,
	user,
} = await import("@moosa/db");
const { syncConnection } = await import("../src/lib/bank/store");
const { toPurchases } = await import("../src/lib/bank/map");
const { addSplit } = await import("../src/lib/money/splits");
const { dedupe } = await import("../src/lib/import/dedupe");
const { history, spending } = await import("../src/lib/import/history");
const { localDay } = await import("../src/lib/import/values");

import type { BankClient, EbTransaction } from "../src/lib/bank/client";

const online = await db.execute(sql`select 1`).then(
	() => true,
	() => false,
);
const skip = online ? false : "local database not running (pnpm db:up)";

const ME = `test-splits-sync-${randomUUID()}`;
const day = localDay(new Date(Date.now() - 2 * 86_400_000));
const entry: EbTransaction = {
	transaction_amount: { amount: "9000", currency: "HUF" },
	credit_debit_indicator: "DBIT",
	status: "BOOK",
	booking_date: day,
	creditor: { name: "LIDL Budapest 112" },
};
const client = {
	transactions: async () => [entry],
} as unknown as BankClient;

let connectionId = "";
let purchaseId = "";
let bankAmount = "";

before(async () => {
	if (!online) return;
	await db
		.insert(user)
		.values({ id: ME, name: "Splits sync test", email: `${ME}@example.test` });
	const [connection] = await db
		.insert(bankConnections)
		.values({
			userId: ME,
			bank: "TEST",
			country: "HU",
			sessionId: "test-session",
			validUntil: new Date(Date.now() + 30 * 86_400_000),
		})
		.returning({ id: bankConnections.id });
	connectionId = connection.id;
	const [account] = await db
		.insert(bankAccounts)
		.values({ connectionId, uid: "test-account", identity: "test" })
		.returning({ id: bankAccounts.id });
	const [p] = toPurchases([entry]);
	const [row] = await db
		.insert(transactions)
		.values({
			userId: ME,
			amount: p.amount,
			currency: p.currency,
			merchantRaw: p.merchantRaw,
			merchantName: p.merchantName,
			category: p.category,
			occurredAt: p.occurredAt,
			source: "bank",
		})
		.returning({ id: transactions.id, amount: transactions.amount });
	purchaseId = row.id;
	bankAmount = row.amount;
	await db
		.insert(transactionFlags)
		.values({ transactionId: row.id, fixedCost: false, dateOnly: true });
	await db.insert(bankEntries).values({
		accountId: account.id,
		refHash: p.refHash,
		transactionId: row.id,
		owned: true,
		pending: false,
	});
});

after(async () => {
	if (online) await db.delete(user).where(eq(user.id, ME));
	await (db.$client as { end: () => Promise<void> }).end();
});

const purchaseCount = async () =>
	(
		await db
			.select({ id: transactions.id })
			.from(transactions)
			.where(eq(transactions.userId, ME))
	).length;

test("a split leaves the bank sync and the statement import seeing the bank's amount", {
	skip,
}, async () => {
	for (const amount of ["3000", "1500"])
		assert.equal(
			(await addSplit(ME, { transactionId: purchaseId, amount })).ok,
			true,
		);
	assert.equal(await purchaseCount(), 1);

	for (let i = 0; i < 2; i++) {
		const row = await db.query.bankConnections.findFirst({
			where: (c, { eq }) => eq(c.id, connectionId),
		});
		assert.ok(row);
		assert.deepEqual(await syncConnection(client, row), {
			imported: 0,
			linked: 0,
		});
		assert.equal(await purchaseCount(), 1);
	}

	const [stored] = await db
		.select({
			amount: transactions.amount,
			currency: transactions.currency,
			merchantRaw: transactions.merchantRaw,
			merchantName: transactions.merchantName,
			category: transactions.category,
			occurredAt: transactions.occurredAt,
		})
		.from(transactions)
		.where(eq(transactions.id, purchaseId));
	assert.equal(stored.amount, bankAmount);
	assert.equal(Number(stored.amount), 9000);

	const candidate = {
		cents: Math.round(Math.abs(Number(stored.amount)) * 100),
		amount: stored.amount,
		currency: stored.currency,
		merchantRaw: stored.merchantRaw,
		merchantName: stored.merchantName,
		category: stored.category,
		occurredAt: stored.occurredAt,
		day: localDay(stored.occurredAt),
		dateOnly: false,
		fixedCost: false,
	};
	const result = dedupe([candidate], await history(ME));
	assert.equal(result.duplicates, 1);
	assert.equal(result.fresh.length, 0);

	const [mine] = (await spending(ME)).filter((r) => r.id === purchaseId);
	assert.equal(mine.amount, "4500.00");
	assert.equal(mine.paid, bankAmount);
});
