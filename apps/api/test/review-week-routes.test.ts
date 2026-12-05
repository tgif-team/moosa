// GET /api/review/week (#69) against the local dev database, through the
// real app: a throwaway user with one goal and no purchases. Skipped when the
// database isn't running (`pnpm db:up`).
//   pnpm --filter @moosa/api exec tsx --test test/review-week-routes.test.ts
import assert from "node:assert/strict";
import { generateKeyPairSync, randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { weekSummarySchema } from "@moosa/shared";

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

const { db, eq, sql, user } = await import("@moosa/db");
const { app } = await import("../src/app");
const { todayIn } = await import("../src/lib/review/dates");
const { addDays, weekdayIndex } = await import("../src/lib/score/util");

const online = await db.execute(sql`select 1`).then(
	() => true,
	() => false,
);
const skip = online ? false : "local database not running (pnpm db:up)";

const email = `test-week-${randomUUID()}@example.test`;
let me = "";
let token = "";

const today = todayIn(new Date());
const thisMonday = addDays(today, -weekdayIndex(today));
const nextMonday = addDays(thisMonday, 7);

before(async () => {
	if (!online) return;
	const res = await app.request("/api/auth/sign-up/email", {
		method: "POST",
		headers: { "content-type": "application/json", origin: "moosa://" },
		body: JSON.stringify({ email, password: randomUUID(), name: "Week test" }),
	});
	assert.equal(res.status, 200, await res.clone().text());
	token = res.headers.get("set-auth-token") ?? "";
	me = ((await res.json()) as { user: { id: string } }).user.id;
	const goal = await call("POST", "/api/goals", {
		type: "limit",
		originalWords: "coffee under 5000 a week",
		subject: "coffee",
		cap: { amount: "5000", currency: "HUF" },
		period: "week",
	});
	assert.equal(goal.status, 201, await goal.clone().text());
});

after(async () => {
	if (online) await db.delete(user).where(eq(user.id, me));
	await (db.$client as { end: () => Promise<void> }).end();
});

const call = (method: string, path: string, body?: unknown) =>
	app.request(path, {
		method,
		headers: {
			authorization: `Bearer ${token}`,
			"content-type": "application/json",
		},
		body: body === undefined ? undefined : JSON.stringify(body),
	});

const get = async (path: string) => {
	const res = await call("GET", path);
	return {
		status: res.status,
		body: (await res.json()) as Record<string, unknown>,
	};
};

test("a start that is not a Monday is refused", { skip }, async () => {
	const r = await get("/api/review/week?start=2026-12-01");
	assert.equal(r.status, 400);
	assert.deepEqual(r.body, { error: "start is not a Monday" });
});

test("a week that has not started is refused", { skip }, async () => {
	const r = await get(`/api/review/week?start=${nextMonday}`);
	assert.equal(r.status, 400);
	assert.deepEqual(r.body, { error: "start is in the future" });
});

test("a missing start is an invalid query", { skip }, async () => {
	const r = await get("/api/review/week");
	assert.equal(r.status, 400);
	assert.equal(r.body.error, "Invalid query");
});

test("this week: the summary with the goal and the rules' sentences", {
	skip,
}, async () => {
	const r = await get(`/api/review/week?start=${thisMonday}`);
	assert.equal(r.status, 200, JSON.stringify(r.body));
	const body = weekSummarySchema.parse(r.body);
	assert.equal(body.start, thisMonday);
	assert.equal(body.average, null);
	assert.equal(body.sentences.source, "rules");
	assert.equal(body.goals.length, 1);
});

// Needs no database: the auth check runs before anything else.
test("signed out gets 401", async () => {
	const res = await app.request(`/api/review/week?start=${thisMonday}`);
	assert.equal(res.status, 401);
});
