// POST /api/demo/nudge (#114) against the local dev database, through the real
// app, with the demo button's body and no decision or Mistral key. Skipped when
// the database isn't running (`pnpm db:up`).
//   pnpm --filter @moosa/api exec tsx --test test/demo-nudge-routes.test.ts
import assert from "node:assert/strict";
import { generateKeyPairSync, randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { demoNudgeBody } from "../../mobile/lib/demo-nudge-body";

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
delete process.env.MISTRAL_API_KEY;
delete process.env.DECISION_API_KEY;

const { db, eq, sql, transactions, user } = await import("@moosa/db");
const { app } = await import("../src/app");

const online = await db.execute(sql`select 1`).then(
	() => true,
	() => false,
);
const skip = online ? false : "local database not running (pnpm db:up)";

let me = "";
let token = "";

before(async () => {
	if (!online) return;
	const res = await app.request("/api/auth/sign-up/email", {
		method: "POST",
		headers: { "content-type": "application/json", origin: "moosa://" },
		body: JSON.stringify({
			email: `test-nudge-${randomUUID()}@example.test`,
			password: randomUUID(),
			name: "Nudge test",
		}),
	});
	assert.equal(res.status, 200, await res.clone().text());
	token = res.headers.get("set-auth-token") ?? "";
	me = ((await res.json()) as { user: { id: string } }).user.id;
});

after(async () => {
	if (online) await db.delete(user).where(eq(user.id, me));
	await (db.$client as { end: () => Promise<void> }).end();
});

async function post(path: string, body?: unknown) {
	const res = await app.request(path, {
		method: "POST",
		headers: {
			authorization: `Bearer ${token}`,
			"content-type": "application/json",
		},
		body: body === undefined ? undefined : JSON.stringify(body),
	});
	assert.equal(res.status, 200, await res.clone().text());
	return (await res.json()) as {
		sent: boolean;
		reason?: string;
		message?: { evidence: string | null };
	};
}

const tap = () => post("/api/demo/nudge", demoNudgeBody(null));

test("the demo button sends on a reset persona, also past the daily limit", {
	skip,
}, async () => {
	await post("/api/demo/reset");
	// Two nudges are the daily limit; rehearsals need a third.
	for (let i = 1; i <= 3; i++) {
		const r = await tap();
		assert.equal(r.sent, true, `tap ${i}: ${r.reason}`);
		assert.equal(r.message?.evidence, "4 of your last 5 long Tuesdays");
	}
});

test("the demo button does not claim a pattern that isn't there", {
	skip,
}, async () => {
	await post("/api/demo/reset");
	await db
		.delete(transactions)
		.where(
			sql`${transactions.userId} = ${me} and ${transactions.category} = 'fast_food'`,
		);
	const r = await tap();
	assert.equal(r.sent, false);
	assert.equal(r.reason, "no_evidence");
});
