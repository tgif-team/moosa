import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { describe, test } from "node:test";
import {
	patternDraftResponseSchema,
	patternGoalResponseSchema,
	patternsResponseSchema,
	patternVerdictResponseSchema,
} from "@moosa/shared";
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
	goals: async () => [],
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

test("list, then a verdict on it, then taken back", async () => {
	const res = await app.request("/", { headers: { "x-user": "a" } });
	assert.equal(res.status, 200);
	const { patterns } = patternsResponseSchema.parse(await res.json());
	const id = patterns[0]?.id as string;
	assert.equal(patterns[0]?.coveredByGoalId, null);

	const fine = await post(id, '{"verdict":"fine"}');
	assert.equal(fine.status, 200);
	assert.equal(
		patternVerdictResponseSchema.parse(await fine.json()).pattern.verdict,
		"fine",
	);
	const undo = await post(id, '{"verdict":"none"}');
	assert.equal(undo.status, 200);
	assert.equal(
		patternVerdictResponseSchema.parse(await undo.json()).pattern.verdict,
		"none",
	);

	assert.equal((await post(id, '{"verdict":"fine"}', "b")).status, 404);
	// Yes and Tweak are saved with their goal, not on their own.
	assert.equal((await post(id, '{"verdict":"yes"}')).status, 400);
	assert.equal((await post(id, "{}")).status, 400);
	assert.equal((await post(id, "{")).status, 400);
	for (const bad of [
		"x",
		"1'%20or%201=1",
		"00000000-0000-4000-8000-000000000999",
	])
		assert.equal((await post(bad, '{"verdict":"fine"}')).status, 404, bad);
});

describe("taking an answer back", () => {
	const refreshed: string[] = [];
	const fresh = patternsRoute(
		makePatternService({
			store: memoryStore(),
			loadRaw: async () => emptyRaw(),
			purchases: async () => purchasesOf([pattern]),
			detect: () => ({ patterns: [pattern], learning: false }),
			explainer: { write: async () => null, isLive: false },
			goals: async () => [],
		}),
		async (h) => h.get("x-user") ?? undefined,
		(u) => refreshed.push(u),
	);
	const list = async () =>
		patternsResponseSchema.parse(
			await (await fresh.request("/", { headers: { "x-user": "a" } })).json(),
		);
	const post = (id: string, body: string) =>
		fresh.request(`/${id}/verdict`, {
			method: "POST",
			headers: { "content-type": "application/json", "x-user": "a" },
			body,
		});

	test("taking a fine answer back lists the pattern again and tells Today", async () => {
		const id = (await list()).patterns[0]?.id as string;
		assert.equal((await post(id, '{"verdict":"fine"}')).status, 200);
		assert.equal((await list()).patterns.length, 0);
		const res = await fresh.request(`/${id}/verdict`, {
			method: "DELETE",
			headers: { "x-user": "a" },
		});
		assert.equal(res.status, 204);
		assert.equal((await list()).patterns[0]?.verdict, "none");
		assert.deepEqual(refreshed, ["a", "a"]);
		assert.equal(
			(
				await fresh.request(`/${id}/verdict`, {
					method: "DELETE",
					headers: { "x-user": "a" },
				})
			).status,
			204,
		);
	});

	test("another user's pattern, a bad id and a signed-out call change nothing", async () => {
		const id = (await list()).patterns[0]?.id as string;
		const before = refreshed.length;
		assert.equal(
			(
				await fresh.request(`/${id}/verdict`, {
					method: "DELETE",
					headers: { "x-user": "b" },
				})
			).status,
			404,
		);
		assert.equal(
			(
				await fresh.request("/nope/verdict", {
					method: "DELETE",
					headers: { "x-user": "a" },
				})
			).status,
			404,
		);
		assert.equal(
			(await fresh.request(`/${id}/verdict`, { method: "DELETE" })).status,
			401,
		);
		assert.equal(refreshed.length, before);
	});
});

test("a draft, then its goal saved with the answer", async () => {
	const { patterns } = patternsResponseSchema.parse(
		await (await app.request("/", { headers: { "x-user": "a" } })).json(),
	);
	const id = patterns[0]?.id as string;
	const get = (path: string, user = "a") =>
		app.request(path, { headers: { "x-user": user } });

	const res = await get(`/${id}/draft`);
	assert.equal(res.status, 200);
	const { draft } = patternDraftResponseSchema.parse(await res.json());
	assert.equal(draft.type === "swap" && draft.avoid, "fast food");
	assert.equal((await get(`/${id}/draft`, "b")).status, 404);
	assert.equal((await get("/x/draft")).status, 404);
	assert.equal((await get(`/${id}/draft`, "")).status, 401);

	const save = (body: unknown, user = "a") =>
		app.request(`/${id}/goal`, {
			method: "POST",
			headers: { "content-type": "application/json", "x-user": user },
			body: JSON.stringify(body),
		});
	assert.equal((await save({ verdict: "fine", goal: draft })).status, 400);
	assert.equal((await save({ verdict: "yes" })).status, 400);
	assert.equal((await save({ verdict: "yes", goal: draft }, "b")).status, 404);
	const saved = await save({ verdict: "yes", goal: draft });
	assert.equal(saved.status, 201);
	const body = patternGoalResponseSchema.parse(await saved.json());
	assert.equal(body.pattern.verdict, "yes");
	assert.deepEqual(
		{ ...body.goal, id: undefined },
		{ ...draft, id: undefined },
	);
});
