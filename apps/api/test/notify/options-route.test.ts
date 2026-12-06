import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { test } from "node:test";
import { moosaOptionsResponseSchema } from "@moosa/shared";
import { optionFrom, optionsFrom } from "../../src/lib/moosa/option";

process.env.DOTWIRE_PRIVATE_KEY_PEM = generateKeyPairSync("slh-dsa-sha2-256s")
	.privateKey.export({ type: "pkcs8", format: "pem" })
	.toString();
process.env.DOTWIRE_URL ??= "http://localhost:1";
process.env.DOTWIRE_ISSUER ??= "test";
process.env.DOTWIRE_AUDIENCE ??= "test";
process.env.DOTWIRE_KEY_ID ??= "test";
process.env.BETTER_AUTH_SECRET ??= "test-secret-test-secret-test-secret-00";
const { moosaOptionsRouter } = await import("../../src/routes/options");

const option = {
	placeId: "x",
	name: "Menza",
	price: { amount: "1500", currency: "HUF" },
	walkMinutes: 4,
	line: "Menza has soup.",
};

function setup() {
	const seen: unknown[][] = [];
	const app = moosaOptionsRouter(
		async (userId, _at, category, position) => {
			seen.push([userId, category, position]);
			return [option];
		},
		async (h) => h.get("x-user") ?? undefined,
	);
	const post = (body: unknown, user: string | null = "a") =>
		app.request("/options", {
			method: "POST",
			headers: {
				"content-type": "application/json",
				...(user ? { "x-user": user } : {}),
			},
			body: JSON.stringify(body),
		});
	return { seen, post };
}

test("signed out: 401 before anything is read", async () => {
	const { seen, post } = setup();
	assert.equal((await post({ category: "fast_food" }, null)).status, 401);
	assert.equal((await post({}, null)).status, 401);
	assert.deepEqual(seen, []);
});

test("places for the category, with and without a position", async () => {
	const { seen, post } = setup();
	const position = { lat: 47.488936, lng: 19.06059 };
	const res = await post({ category: "fast_food", position });
	assert.equal(res.status, 200);
	assert.deepEqual(moosaOptionsResponseSchema.parse(await res.json()), {
		options: [option],
	});
	await post({ category: "coffee" });
	assert.deepEqual(seen, [
		["a", "fast_food", position],
		["a", "coffee", null],
	]);
});

test("a bad request is refused without echoing it", async () => {
	const { seen, post } = setup();
	const res = await post({
		category: "fast_food",
		position: { lat: 91.5, lng: 0 },
	});
	assert.equal(res.status, 400);
	assert.deepEqual(await res.json(), { error: "Invalid request" });
	assert.equal((await post({ category: "" })).status, 400);
	assert.deepEqual(seen, []);
});

test("the picker gives up to two places, the first being the nudge's", () => {
	const at = new Date("2026-12-08T11:00:00Z");
	const input = {
		at,
		category: "fast_food",
		goals: [],
		purchases: [
			{
				category: "fast_food",
				occurredAt: new Date("2026-12-01T11:00:00Z"),
				amount: "9000",
				currency: "HUF",
				merchantName: "Corvinus Buffet",
				merchantRaw: "Corvinus Buffet",
				locationType: "campus" as const,
			},
		],
	};
	const options = optionsFrom(input);
	assert.equal(options.length, 2);
	assert.deepEqual(optionFrom(input), options[0]);
	assert.deepEqual(optionsFrom({ ...input, category: "transport" }), []);
	assert.deepEqual(optionsFrom({ ...input, purchases: [] }), []);
});
