import assert from "node:assert/strict";
import { generateKeyPairSync, randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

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
delete process.env.DECISION_API_KEY;
delete process.env.MISTRAL_API_KEY;

const { db, eq, sql, user, transactions, merchantAnswers } = await import(
	"@moosa/db"
);
const { app } = await import("../src/app");
const { keyOf } = await import("../src/lib/categorise/names");
const { setLabel } = await import("../src/lib/money/store");

const online = await db.execute(sql`select 1`).then(
	() => true,
	() => false,
);
const skip = online ? false : "local database not running (pnpm db:up)";

const email = `test-guessed-${randomUUID()}@example.test`;
const merchant = `Guess Shop ${randomUUID()}`;
const key = keyOf({ merchantName: merchant, merchantRaw: merchant });
let me = "";
let token = "";
let txId = "";

before(async () => {
	if (!online) return;
	const res = await app.request("/api/auth/sign-up/email", {
		method: "POST",
		headers: { "content-type": "application/json", origin: "moosa://" },
		body: JSON.stringify({ email, password: randomUUID(), name: "Guessed" }),
	});
	assert.equal(res.status, 200, await res.clone().text());
	token = res.headers.get("set-auth-token") ?? "";
	me = ((await res.json()) as { user: { id: string } }).user.id;
	const [row] = await db
		.insert(transactions)
		.values({
			userId: me,
			amount: "5000",
			currency: "HUF",
			merchantRaw: merchant,
			merchantName: merchant,
			category: "shopping",
			occurredAt: new Date(),
			source: "bank",
		})
		.returning();
	txId = row.id;
});

after(async () => {
	if (online) {
		await db.delete(merchantAnswers).where(eq(merchantAnswers.key, key));
		await db.delete(user).where(eq(user.id, me));
	}
	await (db.$client as { end: () => Promise<void> }).end();
});

const cache = (confidence: number) =>
	db
		.insert(merchantAnswers)
		.values({ key, category: "shopping", confidence })
		.onConflictDoUpdate({
			target: merchantAnswers.key,
			set: { category: "shopping", confidence },
		});

const guessed = async () => {
	const res = await app.request(`/api/transactions/${txId}`, {
		headers: { authorization: `Bearer ${token}` },
	});
	assert.equal(res.status, 200);
	return ((await res.json()) as { guessed: boolean }).guessed;
};

test("a shaky shared category is Moosa's guess until the user answers", {
	skip,
}, async () => {
	await cache(0.8);
	assert.equal(await guessed(), false);
	await cache(0.4);
	assert.equal(await guessed(), true);
	await setLabel(me, key, { direction: "out", category: "shopping" });
	assert.equal(await guessed(), false);
});
