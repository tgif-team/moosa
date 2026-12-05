import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { test } from "node:test";
import { patternsResponseSchema } from "@moosa/shared";
import { makePatternService } from "../../src/lib/patterns/service";
import { emptyRaw, found, purchasesOf } from "./fixtures";
import { memoryStore } from "./memory-store";

process.env.DOTWIRE_PRIVATE_KEY_PEM = generateKeyPairSync("slh-dsa-sha2-256s")
	.privateKey.export({ type: "pkcs8", format: "pem" })
	.toString();
process.env.DOTWIRE_URL ??= "http://localhost:1";
process.env.DOTWIRE_ISSUER ??= "test";
process.env.DOTWIRE_AUDIENCE ??= "test";
process.env.DOTWIRE_KEY_ID ??= "test";
process.env.BETTER_AUTH_SECRET ??= "test-secret-test-secret-test-secret-00";
const { patternsRoute } = await import("../../src/routes/patterns");

const pattern = found();
const service = makePatternService({
	store: memoryStore(),
	loadRaw: async () => emptyRaw(),
	purchases: async () => purchasesOf([pattern]),
	detect: () => ({ patterns: [pattern], learning: false }),
	explainer: { write: async () => null, isLive: false },
});
// The test's stand-in for the session: the header names the user.
const app = patternsRoute(service, async (h) => h.get("x-user") ?? undefined);

const post = (id: string, body: string, user = "a") =>
	app.request(`/${id}/verdict`, {
		method: "POST",
		headers: { "content-type": "application/json", "x-user": user },
		body,
	});

test("signed out gets 401, before the body is looked at", async () => {
	assert.equal((await app.request("/")).status, 401);
	assert.equal((await post("x", "{", "")).status, 401);
});

test("list, then a verdict on it", async () => {
	const res = await app.request("/", { headers: { "x-user": "a" } });
	assert.equal(res.status, 200);
	const { patterns } = patternsResponseSchema.parse(await res.json());
	const id = patterns[0]?.id as string;

	const yes = await post(id, '{"verdict":"yes"}');
	assert.equal(yes.status, 200);
	assert.equal(
		((await yes.json()) as { draft: { type: string } }).draft.type,
		"swap",
	);

	assert.equal((await post(id, '{"verdict":"yes"}', "b")).status, 404);
	assert.equal((await post(id, '{"verdict":"none"}')).status, 400);
	assert.equal((await post(id, "{}")).status, 400);
	assert.equal((await post(id, "{")).status, 400);
	for (const bad of [
		"x",
		"1'%20or%201=1",
		"00000000-0000-4000-8000-000000000999",
	])
		assert.equal((await post(bad, '{"verdict":"fine"}')).status, 404, bad);
});
