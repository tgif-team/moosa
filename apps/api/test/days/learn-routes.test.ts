import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { test } from "node:test";
import {
	dayInsightsResponseSchema,
	daysResponseSchema,
	tellDayResponseSchema,
} from "@moosa/shared";
import { Hono } from "hono";
import type { DaysService } from "../../src/lib/days/service";

process.env.DOTWIRE_PRIVATE_KEY_PEM = generateKeyPairSync("slh-dsa-sha2-256s")
	.privateKey.export({ type: "pkcs8", format: "pem" })
	.toString();
process.env.DOTWIRE_URL ??= "http://localhost:1";
process.env.DOTWIRE_ISSUER ??= "test";
process.env.DOTWIRE_AUDIENCE ??= "test";
process.env.DOTWIRE_KEY_ID ??= "test";
process.env.BETTER_AUTH_SECRET ??= "test-secret-test-secret-test-secret-00";
const { daysLearnRoute } = await import("../../src/routes/days-learn");
const { daysRoute } = await import("../../src/routes/days");

const ID = "00000000-0000-4000-8000-000000000001";
const told: { user: string; body: unknown }[] = [];
let fail = false;
const service = {
	async tell(user: string, body: { date: string; words: string }) {
		if (fail) throw new Error("words: Lunch with Anna");
		told.push({ user, body });
		return {
			id: ID,
			drafts: [],
			reply: "Kept. Moosa will use this for the day.",
		};
	},
	async insights() {
		return {
			insights: [
				{
					id: "busy_free:food",
					figure: "2.1×",
					unit: "on busy days",
					title: "Busy days cost you 2.1×.",
					detail: "Tomorrow has 6 h booked.",
					goal: null,
					action: {
						type: "open_day" as const,
						label: "Plan tomorrow",
						date: "2026-12-07",
					},
					dates: [],
				},
			],
		};
	},
};
const days = {
	async days() {
		return {
			days: [],
			comparisons: [],
			calendar: false,
			firstDay: null,
			more: false,
		};
	},
	async sources() {
		return { sources: [] };
	},
} as unknown as DaysService;

const userOf = async (h: Headers) => h.get("x-user") ?? undefined;
// Mounted the way app.ts mounts them: two routers on /days.
const app = new Hono()
	.basePath("/api")
	.route("/days", daysRoute(days, userOf))
	.route("/days", daysLearnRoute(service as never, userOf));

const tell = (body: unknown, user = "a") =>
	app.request("/api/days/tell", {
		method: "POST",
		headers: {
			"content-type": "application/json",
			...(user ? { "x-user": user } : {}),
		},
		body: JSON.stringify(body),
	});

test("signed out gets 401, even with a bad body", async () => {
	assert.equal(
		(await tell({ date: "2026-12-05", words: "Gym" }, "")).status,
		401,
	);
	assert.equal((await tell({ nope: 1 }, "")).status, 401);
	assert.equal((await app.request("/api/days/insights")).status, 401);
	assert.equal(told.length, 0);
});

test("tell: 200 with the response shape; the body reaches the service", async () => {
	const res = await tell({
		date: "2026-12-05",
		words: "  Gym 7-8, shake 1500  ",
	});
	assert.equal(res.status, 200);
	tellDayResponseSchema.parse(await res.json());
	assert.deepEqual(told.pop(), {
		user: "a",
		body: { date: "2026-12-05", words: "Gym 7-8, shake 1500" },
	});
});

test("tell: bad bodies are 400", async () => {
	for (const body of [
		{ date: "2026-12-05", words: "" },
		{ date: "2026-12-05", words: "x".repeat(401) },
		{ date: "5 Dec", words: "Gym" },
		{ date: "2026-12-05", words: "Gym", extra: 1 },
	])
		assert.equal((await tell(body)).status, 400, JSON.stringify(body));
	assert.equal(told.length, 0);
});

test("errors are generic, never the error text", async () => {
	fail = true;
	const res = await tell({ date: "2026-12-05", words: "Lunch with Anna" });
	fail = false;
	assert.equal(res.status, 500);
	assert.ok(!(await res.text()).includes("Anna"));
});

test("insights: 200 with the response shape", async () => {
	const res = await app.request("/api/days/insights", {
		headers: { "x-user": "a" },
	});
	assert.equal(res.status, 200);
	dayInsightsResponseSchema.parse(await res.json());
});

test("both routers answer on /days", async () => {
	const res = await app.request("/api/days?count=3", {
		headers: { "x-user": "a" },
	});
	assert.equal(res.status, 200);
	daysResponseSchema.parse(await res.json());
	assert.equal(
		(await app.request("/api/days/sources", { headers: { "x-user": "a" } }))
			.status,
		200,
	);
});
