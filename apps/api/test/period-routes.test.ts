// GET /api/period and /api/period/story (#238) against the local dev
// database, through the real app: a throwaway user with a few weeks of
// purchases, money in and one answered purchase. Skipped when the database
// isn't running (`pnpm db:up`).
//   pnpm --filter @moosa/api exec tsx --test test/period-routes.test.ts
import assert from "node:assert/strict";
import { generateKeyPairSync, randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { periodStorySchema, periodSummarySchema } from "@moosa/shared";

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

const { db, eq, sql, user, transactions, moneyIn, purchaseContext } =
	await import("@moosa/db");
const { app } = await import("../src/app");
const { todayIn } = await import("../src/lib/review/dates");
const { addDays } = await import("../src/lib/score/util");

const online = await db.execute(sql`select 1`).then(
	() => true,
	() => false,
);
const skip = online ? false : "local database not running (pnpm db:up)";

const email = `test-period-${randomUUID()}@example.test`;
let me = "";
let token = "";
let coffeeId = "";

const today = todayIn(new Date());
const noon = (date: string) => new Date(`${date}T12:00:00Z`);

before(async () => {
	if (!online) return;
	const res = await app.request("/api/auth/sign-up/email", {
		method: "POST",
		headers: { "content-type": "application/json", origin: "moosa://" },
		body: JSON.stringify({
			email,
			password: randomUUID(),
			name: "Period test",
		}),
	});
	assert.equal(res.status, 200, await res.clone().text());
	token = res.headers.get("set-auth-token") ?? "";
	me = ((await res.json()) as { user: { id: string } }).user.id;

	const rows: (typeof transactions.$inferInsert)[] = [];
	const add = (
		date: string,
		amount: string,
		category: string,
		name: string,
	) => {
		const id = randomUUID();
		rows.push({
			id,
			userId: me,
			amount,
			currency: "HUF",
			merchantRaw: name.toUpperCase(),
			merchantName: name,
			category,
			occurredAt: noon(date),
			source: "seed",
		});
		return id;
	};
	// Six days of groceries, a coffee yesterday, five weeks of quieter history.
	for (let i = 1; i <= 6; i++)
		add(addDays(today, -i), "2000", "groceries", "Aldi");
	coffeeId = add(addDays(today, -1), "1500", "coffee", "Espresso Embassy");
	for (let i = 7; i <= 40; i++)
		add(addDays(today, -i), "1000", "groceries", "Aldi");
	await db.insert(transactions).values(rows);
	await db.insert(purchaseContext).values({
		transactionId: coffeeId,
		userId: me,
		kind: "impulse",
		source: "transaction",
		decidedBy: "user",
	});
	await db.insert(moneyIn).values([
		{
			userId: me,
			refHash: randomUUID(),
			amount: "50000",
			currency: "HUF",
			payerName: "ACME Kft",
			payerKey: "acmekft",
			category: "salary",
			occurredAt: noon(addDays(today, -2)),
		},
		{
			userId: me,
			refHash: randomUUID(),
			amount: "3000",
			currency: "HUF",
			payerName: "Kovács Anna",
			payerKey: "kovacsanna",
			category: "paid_back",
			occurredAt: noon(addDays(today, -3)),
		},
	]);
});

after(async () => {
	if (online) await db.delete(user).where(eq(user.id, me));
	await (db.$client as { end: () => Promise<void> }).end();
});

const call = (path: string, auth = true) =>
	app.request(path, {
		headers: auth ? { authorization: `Bearer ${token}` } : {},
	});

const get = async (path: string) => {
	const res = await call(path);
	return {
		status: res.status,
		body: (await res.json()) as Record<string, unknown>,
	};
};

const q = (from: string, to: string, unit?: string) =>
	`from=${from}&to=${to}${unit ? `&unit=${unit}` : ""}`;

// Needs no database: the auth check runs before anything else.
test("signed out gets 401 on both routes", async () => {
	const range = q(addDays(today, -6), today);
	assert.equal((await call(`/api/period?${range}`, false)).status, 401);
	assert.equal((await call(`/api/period/story?${range}`, false)).status, 401);
});

test("a period that ends before it starts is refused", { skip }, async () => {
	const r = await get(`/api/period?${q(today, addDays(today, -3))}`);
	assert.equal(r.status, 400);
	assert.deepEqual(r.body, { error: "from is after to" });
});

test("a period that is too long is refused", { skip }, async () => {
	const r = await get(
		`/api/period?${q(addDays(today, -300), addDays(today, 100))}`,
	);
	assert.equal(r.status, 400);
	assert.deepEqual(r.body, { error: "too long" });
});

test("a period that starts too far back is refused", { skip }, async () => {
	const r = await get(
		`/api/period?${q(addDays(today, -400), addDays(today, -390))}`,
	);
	assert.equal(r.status, 400);
	assert.deepEqual(r.body, { error: "too far back" });
});

test("a period that has not started is refused", { skip }, async () => {
	const r = await get(`/api/period?${q(addDays(today, 1), addDays(today, 3))}`);
	assert.equal(r.status, 400);
	assert.deepEqual(r.body, { error: "the period has not started" });
});

test("a bad or missing query is invalid", { skip }, async () => {
	for (const path of [
		"/api/period",
		"/api/period?from=yesterday&to=today",
		`/api/period?${q(addDays(today, -6), today, "decade")}`,
	]) {
		const r = await get(path);
		assert.equal(r.status, 400, path);
		assert.deepEqual(r.body, { error: "Invalid period" }, path);
	}
	const story = await get("/api/period/story?from=2026-13-01&to=2026-13-02");
	assert.equal(story.status, 400);
});

test("a week of money, in the shape the app reads", { skip }, async () => {
	const r = await get(`/api/period?${q(addDays(today, -6), today, "week")}`);
	assert.equal(r.status, 200, JSON.stringify(r.body));
	const body = periodSummarySchema.parse(r.body);
	assert.equal(body.unit, "week");
	assert.equal(body.from, addDays(today, -6));
	assert.equal(body.through, today);
	assert.equal(body.spent.amount, "13500.00");
	assert.equal(body.purchases, 7);
	assert.equal(body.in.amount, "53000.00");
	assert.equal(body.bars.length, 7);
	assert.equal(body.barUnit, "day");
	assert.ok(body.usual, "five weeks of history is enough for a usual");
	assert.equal(body.usual.basis, "periods");
	assert.deepEqual(
		body.categories.map((c) => c.category),
		["groceries", "coffee"],
	);
	assert.equal(body.impulse.rows.length, 1);
	assert.equal(body.impulse.rows[0]?.row.id, coffeeId);
	assert.equal(body.impulse.rows[0]?.source, "said");
	assert.equal(body.impulse.unanswered, 6);
	assert.equal(body.moneyIn.rows.length, 2);
	assert.equal(body.friends.back.amount, "3000.00");
	assert.equal(
		body.days[0]?.date,
		addDays(today, -1),
		"newest day with anything first",
	);
	assert.equal(body.ask, `Explain ${body.label}`);
});

test("unit defaults to custom", { skip }, async () => {
	const r = await get(`/api/period?${q(addDays(today, -6), today)}`);
	assert.equal(r.status, 200);
	assert.equal(periodSummarySchema.parse(r.body).unit, "custom");
});

test("another user's purchases never show", { skip }, async () => {
	const res = await app.request("/api/auth/sign-up/email", {
		method: "POST",
		headers: { "content-type": "application/json", origin: "moosa://" },
		body: JSON.stringify({
			email: `test-period-${randomUUID()}@example.test`,
			password: randomUUID(),
			name: "Other",
		}),
	});
	assert.equal(res.status, 200);
	const otherToken = res.headers.get("set-auth-token") ?? "";
	const otherId = ((await res.json()) as { user: { id: string } }).user.id;
	try {
		const r = await app.request(`/api/period?${q(addDays(today, -6), today)}`, {
			headers: { authorization: `Bearer ${otherToken}` },
		});
		assert.equal(r.status, 200);
		const body = periodSummarySchema.parse(await r.json());
		assert.equal(body.purchases, 0);
		assert.equal(body.usual, null);
	} finally {
		await db.delete(user).where(eq(user.id, otherId));
	}
});

test("the story is the rules' headline without a model key", {
	skip,
}, async () => {
	const r = await get(
		`/api/period/story?${q(addDays(today, -6), today, "week")}`,
	);
	assert.equal(r.status, 200, JSON.stringify(r.body));
	const story = periodStorySchema.parse(r.body);
	assert.equal(story.source, "rules");
	assert.match(story.text, /^Groceries ran 5 000 Ft past your usual\./);
});

test("the story route refuses the same bad periods", { skip }, async () => {
	const r = await get(`/api/period/story?${q(today, addDays(today, -3))}`);
	assert.equal(r.status, 400);
	assert.deepEqual(r.body, { error: "from is after to" });
});
