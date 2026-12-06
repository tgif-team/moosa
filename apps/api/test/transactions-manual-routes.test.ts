// A purchase added by hand (#236): POST /api/transactions against the local
// dev database, through the real app. Skipped when the database isn't
// running (`pnpm db:up`).
//   pnpm --filter @moosa/api exec tsx --test test/transactions-manual-routes.test.ts
import assert from "node:assert/strict";
import { generateKeyPairSync, randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import type { Transaction } from "@moosa/shared";

process.env.DATABASE_URL ??=
	"postgres://postgres:postgres@localhost:5433/moosa";
process.env.DOTWIRE_PRIVATE_KEY_PEM = generateKeyPairSync("slh-dsa-sha2-256s")
	.privateKey.export({ type: "pkcs8", format: "pem" })
	.toString();
process.env.DOTWIRE_URL ??= "http://localhost:1";
process.env.DOTWIRE_ISSUER ??= "test";
process.env.DOTWIRE_AUDIENCE ??= "test";
process.env.DOTWIRE_KEY_ID ??= "test";
process.env.BETTER_AUTH_SECRET ??= "test-secret-test-secret-test-secret-00";
// The category model falls back to "other" without a key: no network here.
delete process.env.DECISION_API_KEY;
delete process.env.MISTRAL_API_KEY;

const { db, eq, sql, user } = await import("@moosa/db");
const { app } = await import("../src/app");

const online = await db.execute(sql`select 1`).then(
	() => true,
	() => false,
);
const skip = online ? false : "local database not running (pnpm db:up)";

const email = `test-manual-${randomUUID()}@example.test`;
let me = "";
let token = "";

before(async () => {
	if (!online) return;
	const res = await app.request("/api/auth/sign-up/email", {
		method: "POST",
		headers: { "content-type": "application/json", origin: "moosa://" },
		body: JSON.stringify({ email, password: randomUUID(), name: "Manual" }),
	});
	assert.equal(res.status, 200, await res.clone().text());
	token = res.headers.get("set-auth-token") ?? "";
	me = ((await res.json()) as { user: { id: string } }).user.id;
});

after(async () => {
	if (online) await db.delete(user).where(eq(user.id, me));
	await (db.$client as { end: () => Promise<void> }).end();
});

const post = (body: unknown, signedIn = true) =>
	app.request("/api/transactions", {
		method: "POST",
		headers: {
			...(signedIn ? { authorization: `Bearer ${token}` } : {}),
			"content-type": "application/json",
		},
		body: JSON.stringify(body),
	});

const minutesAgo = (m: number) =>
	new Date(Date.now() - m * 60_000).toISOString();

test("signed out is 401, even with a bad body", { skip }, async () => {
	assert.equal(
		(
			await post(
				{ amount: "1000", what: "Coffee", occurredAt: minutesAgo(1) },
				false,
			)
		).status,
		401,
	);
	assert.equal((await post({}, false)).status, 401);
});

test("a bad purchase is 400 with a reason", { skip }, async () => {
	for (const body of [
		{ amount: "0", what: "Coffee", occurredAt: minutesAgo(1) },
		{ amount: "10000001", what: "Coffee", occurredAt: minutesAgo(1) },
		{ amount: "900", what: "   ", occurredAt: minutesAgo(1) },
		{ amount: "900", what: "Coffee", occurredAt: minutesAgo(-10) },
		{ amount: "900", what: "Coffee", occurredAt: minutesAgo(31 * 24 * 60) },
		{ amount: "900", what: "Coffee", occurredAt: minutesAgo(1), x: 1 },
	]) {
		const res = await post(body);
		assert.equal(res.status, 400, JSON.stringify(body));
		const { error } = (await res.json()) as { error: string };
		assert.equal(typeof error, "string");
	}
});

test("a cash purchase is saved as manual and listed", { skip }, async () => {
	const res = await post({
		amount: "1290",
		what: "  Bread at Lidl ",
		occurredAt: minutesAgo(1),
	});
	assert.equal(res.status, 201);
	const tx = (await res.json()) as Transaction;
	assert.equal(tx.source, "manual");
	assert.deepEqual(tx.money, { amount: "1290.00", currency: "HUF" });
	assert.equal(tx.merchantRaw, "Bread at Lidl");
	assert.equal(tx.merchantName, null, "the user's words stay the title");
	assert.equal(tx.category, "groceries", "the brand rules still place it");

	const list = (await (
		await app.request("/api/transactions", {
			headers: { authorization: `Bearer ${token}` },
		})
	).json()) as Transaction[];
	assert.ok(list.some((t) => t.id === tx.id));

	const flags = await db.query.transactionFlags.findFirst({
		where: (f, { eq }) => eq(f.transactionId, tx.id),
	});
	assert.equal(flags, undefined, "a real time needs no flag");
});

test("a purchase from yesterday keeps date-only and its answer", {
	skip,
}, async () => {
	const noon = new Date();
	noon.setDate(noon.getDate() - 1);
	noon.setHours(12, 0, 0, 0);
	const res = await post({
		amount: "3200",
		what: "Lunch at the canteen",
		occurredAt: noon.toISOString(),
		dateOnly: true,
		kind: "needed",
	});
	assert.equal(res.status, 201);
	const tx = (await res.json()) as Transaction;
	assert.equal(tx.occurredAt, noon.toISOString());
	assert.equal(tx.category, "other", "the model's fallback without a key");

	const flags = await db.query.transactionFlags.findFirst({
		where: (f, { eq }) => eq(f.transactionId, tx.id),
	});
	assert.equal(flags?.dateOnly, true);

	const detail = (await (
		await app.request(`/api/transactions/${tx.id}`, {
			headers: { authorization: `Bearer ${token}` },
		})
	).json()) as {
		purchaseContext: { kind: string; source: string; decidedBy: string };
	};
	assert.equal(detail.purchaseContext.kind, "needed");
	assert.equal(detail.purchaseContext.source, "transaction");
	assert.equal(detail.purchaseContext.decidedBy, "user");
});
