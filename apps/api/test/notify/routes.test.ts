import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { test } from "node:test";

// No database is reached: the session and every query are stubbed.
process.env.DATABASE_URL ??= "postgres://test:test@localhost:1/test";
process.env.BETTER_AUTH_SECRET ??= "test-secret-test-secret-test-secret-00";
process.env.DOTWIRE_PRIVATE_KEY_PEM ??= generateKeyPairSync("slh-dsa-sha2-256s")
	.privateKey.export({ type: "pkcs8", format: "pem" })
	.toString();
process.env.DOTWIRE_URL ??= "http://localhost:1";
process.env.DOTWIRE_ISSUER ??= "test";
process.env.DOTWIRE_AUDIENCE ??= "test";
process.env.DOTWIRE_KEY_ID ??= "test";

const { db, pushTokens } = await import("@moosa/db");
const { auth } = await import("../../src/auth");
const { pushToken } = await import("../../src/routes/push");

type Context = Parameters<Parameters<typeof test>[0] & object>[0];

const signIn = (t: Context) =>
	t.mock.method(auth.api, "getSession", (async () => ({
		user: { id: "me" },
	})) as never);

const send = (method: string, path: string, body?: unknown) =>
	pushToken.request(path, {
		method,
		headers: { "content-type": "application/json" },
		body: body === undefined ? undefined : JSON.stringify(body),
	});

test("signed out, nothing is read or changed", async (t) => {
	t.mock.method(auth.api, "getSession", (async () => null) as never);
	for (const [method, path] of [
		["DELETE", "/"],
		["GET", "/preferences"],
		["PUT", "/preferences"],
	])
		assert.equal(
			(await send(method, path, method === "GET" ? undefined : {})).status,
			401,
			`${method} ${path}`,
		);
});

test("DELETE removes only the signed-in user's token", async (t) => {
	signIn(t);
	let where: unknown;
	t.mock.method(db, "delete", (() => ({
		where: async (w: unknown) => {
			where = w;
		},
	})) as never);
	assert.equal((await send("DELETE", "/", {})).status, 400);
	assert.equal(where, undefined);
	const res = await send("DELETE", "/", { token: "ExpoPushToken[x]" });
	assert.equal(res.status, 200);
	// Only builds the SQL text; nothing is run.
	const query = db
		.select()
		.from(pushTokens)
		.where(where as never)
		.toSQL();
	assert.match(query.sql, /"token" = \$1 and .*"user_id" = \$2/);
	assert.deepEqual(query.params, ["ExpoPushToken[x]", "me"]);
});

test("GET /preferences is all on without a row, else the row", async (t) => {
	signIn(t);
	let rows: unknown[] = [];
	t.mock.method(db, "select", (() => ({
		from: () => ({ where: async () => rows }),
	})) as never);
	assert.deepEqual(await (await send("GET", "/preferences")).json(), {
		purchases: true,
		headsUps: true,
		gym: true,
	});
	rows = [{ purchases: false, headsUps: true, gym: false }];
	assert.deepEqual(await (await send("GET", "/preferences")).json(), rows[0]);
});

test("PUT /preferences stores all three switches for the signed-in user", async (t) => {
	signIn(t);
	const stored: unknown[] = [];
	t.mock.method(db, "insert", (() => ({
		values: (v: unknown) => ({
			onConflictDoUpdate: async () => {
				stored.push(v);
			},
		}),
	})) as never);
	const prefs = { purchases: false, headsUps: true, gym: false };
	assert.equal(
		(await send("PUT", "/preferences", { purchases: false })).status,
		400,
	);
	const res = await send("PUT", "/preferences", {
		...prefs,
		userId: "someone-else",
	});
	assert.deepEqual(await res.json(), prefs);
	assert.deepEqual(stored, [{ userId: "me", ...prefs }]);
});
