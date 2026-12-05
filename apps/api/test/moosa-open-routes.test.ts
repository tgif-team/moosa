// POST /api/moosa/open (#147) against the local dev database: a throwaway
// user signs up; the nudge itself is faked through the router's seam.
// Skipped when the database isn't running (`pnpm db:up`).
import assert from "node:assert/strict";
import { generateKeyPairSync, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { after, before, test } from "node:test";
import { Hono } from "hono";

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

const { db, eq, sql, user } = await import("@moosa/db");
const { app } = await import("../src/app");
const { moosaOpenRouter } = await import("../src/routes/open");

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
			email: `test-open-${randomUUID()}@example.test`,
			password: randomUUID(),
			name: "Open test",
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

function withFake() {
	const seen: { userId: string; position: unknown }[] = [];
	const router = new Hono().basePath("/api").route(
		"/moosa",
		moosaOpenRouter((userId, _now, _run, position) => {
			seen.push({ userId, position });
			return true;
		}),
	);
	const post = (body: unknown, auth = true) =>
		router.request("/api/moosa/open", {
			method: "POST",
			headers: {
				...(auth ? { authorization: `Bearer ${token}` } : {}),
				"content-type": "application/json",
			},
			body: JSON.stringify(body),
		});
	return { seen, post };
}

test("signed out: 401 and no nudge", { skip }, async () => {
	const { seen, post } = withFake();
	assert.equal((await post({}, false)).status, 401);
	assert.deepEqual(seen, []);
});

test("the position in the body reaches the nudge", { skip }, async () => {
	const { seen, post } = withFake();
	const position = { lat: 47.488936, lng: 19.06059 };
	const res = await post({ position });
	assert.equal(res.status, 202);
	assert.deepEqual(await res.json(), { ok: true });
	assert.deepEqual(seen, [{ userId: me, position }]);
});

test("without a position the nudge runs with none", { skip }, async () => {
	const { seen, post } = withFake();
	assert.equal((await post({})).status, 202);
	assert.deepEqual(seen, [{ userId: me, position: null }]);
});

test("a position out of range is refused", { skip }, async () => {
	const { seen, post } = withFake();
	assert.equal((await post({ position: { lat: 91, lng: 0 } })).status, 400);
	assert.deepEqual(seen, []);
});

test("the chat token no longer starts the open nudge", () => {
	const chat = readFileSync(
		new URL("../src/routes/chat.ts", import.meta.url),
		"utf8",
	);
	assert.doesNotMatch(chat, /nudgeOnOpen|speakLater/);
});
