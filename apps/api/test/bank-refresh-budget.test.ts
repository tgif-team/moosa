import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { after, before, test } from "node:test";

process.env.DATABASE_URL ??=
	"postgres://postgres:postgres@localhost:5433/moosa";
const { bankAccounts, bankConnections, db, eq, sql, user } = await import(
	"@moosa/db"
);
const { refreshStaleBanks } = await import("../src/lib/bank/store");

import type { BankClient } from "../src/lib/bank/client";

const online = await db.execute(sql`select 1`).then(
	() => true,
	() => false,
);
const skip = online ? false : "local database not running (pnpm db:up)";

const ME = `test-bank-budget-${randomUUID()}`;

before(async () => {
	if (!online) return;
	await db
		.insert(user)
		.values({ id: ME, name: "Bank budget test", email: `${ME}@example.test` });
	const [row] = await db
		.insert(bankConnections)
		.values({
			userId: ME,
			bank: "TEST",
			country: "HU",
			sessionId: "test-session",
			validUntil: new Date(Date.now() + 30 * 86_400_000),
		})
		.returning({ id: bankConnections.id });
	await db
		.insert(bankAccounts)
		.values({ connectionId: row.id, uid: "test-account", identity: "test" });
});

after(async () => {
	if (online) await db.delete(user).where(eq(user.id, ME));
	await (db.$client as { end: () => Promise<void> }).end();
});

test("a zero budget does not wait for a slow bank", { skip }, async () => {
	const slowClient = {
		transactions: () => new Promise(() => {}),
	} as unknown as BankClient;
	let timer: NodeJS.Timeout | undefined;
	await Promise.race([
		refreshStaleBanks(ME, () => slowClient, {
			psu: null,
			everyMs: 0,
			budgetMs: 0,
		}),
		new Promise((_, reject) => {
			timer = setTimeout(() => reject(new Error("waited for the bank")), 200);
		}),
	]).finally(() => clearTimeout(timer));
});

test("the review's bank check passes a zero budget", () => {
	const source = readFileSync(
		new URL("../src/lib/bank/refresh.ts", import.meta.url),
		"utf8",
	);
	const opener = source.slice(source.indexOf("refreshBankOnOpen"));
	assert.match(opener, /budgetMs: 0/);
});
