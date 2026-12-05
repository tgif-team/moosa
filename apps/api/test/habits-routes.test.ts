import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { test } from "node:test";

process.env.DOTWIRE_PRIVATE_KEY_PEM = generateKeyPairSync("slh-dsa-sha2-256s")
	.privateKey.export({ type: "pkcs8", format: "pem" })
	.toString();
process.env.DOTWIRE_URL ??= "http://localhost:1";
process.env.DOTWIRE_ISSUER ??= "test";
process.env.DOTWIRE_AUDIENCE ??= "test";
process.env.DOTWIRE_KEY_ID ??= "test";
process.env.BETTER_AUTH_SECRET ??= "test-secret-test-secret-test-secret-00";
const { habitsRouter } = await import("../src/routes/habits");

const KNOWN = "00000000-0000-4000-8000-000000000001";
const refreshed: string[] = [];
const retired: string[][] = [];
const app = habitsRouter({
	userId: async (h) => h.get("x-user"),
	answer: async (_u, id, answer) =>
		id === KNOWN
			? { id, kind: "weekday", text: "t", evidence: "e", answer }
			: null,
	refresh: (u) => refreshed.push(u),
	retire: (u, id) => retired.push([u, id]),
});
const put = (id: string, body: string) =>
	app.request(`/noticed/${id}`, {
		method: "PUT",
		headers: { "content-type": "application/json", "x-user": "a" },
		body,
	});

test("a habit answered no tells Today once", async () => {
	const res = await put(KNOWN, '{"answer":"no"}');
	assert.equal(res.status, 200);
	assert.deepEqual(refreshed, ["a"]);
	assert.deepEqual(retired, [["a", KNOWN]]);
});

test("an unknown habit or a bad answer changes nothing and tells nobody", async () => {
	assert.equal(
		(await put("00000000-0000-4000-8000-000000000999", '{"answer":"no"}'))
			.status,
		404,
	);
	assert.equal((await put(KNOWN, '{"answer":"maybe"}')).status, 400);
	assert.deepEqual(refreshed, ["a"]);
	assert.equal(retired.length, 1);
});
