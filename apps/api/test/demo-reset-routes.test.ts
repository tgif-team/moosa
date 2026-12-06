// POST /api/demo/reset (#143) against the local dev database, through the
// real app: a reset gives the same state every time, with exactly the demo
// goal and nothing a rehearsal left behind. Skipped when the database isn't
// running (`pnpm db:up`).
//   pnpm --filter @moosa/api exec tsx --test test/demo-reset-routes.test.ts
import assert from "node:assert/strict";
import { generateKeyPairSync, randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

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

const {
	db,
	eq,
	goals,
	moosaMessages,
	noticedHabits,
	purchaseChecks,
	purchaseReflections,
	sql,
	user,
} = await import("@moosa/db");
const { app } = await import("../src/app");

const online = await db.execute(sql`select 1`).then(
	() => true,
	() => false,
);
const skip = online ? false : "local database not running (pnpm db:up)";

const email = `test-reset-${randomUUID()}@example.test`;
let me = "";
let token = "";

before(async () => {
	if (!online) return;
	const res = await app.request("/api/auth/sign-up/email", {
		method: "POST",
		headers: { "content-type": "application/json", origin: "moosa://" },
		body: JSON.stringify({ email, password: randomUUID(), name: "Reset test" }),
	});
	assert.equal(res.status, 200, await res.clone().text());
	token = res.headers.get("set-auth-token") ?? "";
	me = ((await res.json()) as { user: { id: string } }).user.id;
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

const json = async (method: string, path: string, body?: unknown) => {
	const res = await call(method, path, body);
	assert.ok(res.status < 300, `${method} ${path}: ${await res.clone().text()}`);
	return (await res.json()) as Record<string, unknown> | unknown[];
};

const count = async (table: typeof goals | typeof moosaMessages) =>
	(await db.select().from(table).where(eq(table.userId, me))).length;

/** What a rehearsal leaves: own goals, a Pause with a reason, Moosa messages, a habit. */
async function rehearse() {
	for (const cap of ["15000", "5000"])
		await json("POST", "/api/goals", {
			type: "limit",
			originalWords: `delivery under ${cap}`,
			subject: "delivery",
			cap: { amount: cap, currency: "HUF" },
			period: "week",
		});
	const [check] = await db
		.insert(purchaseChecks)
		.values({
			userId: me,
			site: "example.test",
			pageTitle: "Checkout",
			items: [{ name: "Burger", price: null }],
			total: null,
			category: "delivery",
			alignment: "off_goal",
			question: "Does this fit your goal?",
			questionSource: "rules",
		})
		.returning({ id: purchaseChecks.id });
	await db.insert(purchaseReflections).values({
		checkId: check?.id as string,
		userId: me,
		reason: "Long day",
		decision: "left",
	});
	await db.insert(moosaMessages).values({
		userId: me,
		kind: "nudge",
		trigger: { type: "open" },
		body: "Rehearsal nudge",
	});
	await db.insert(noticedHabits).values({
		userId: me,
		factKey: "weekday:tue:fast_food",
		kind: "weekday",
		text: "Fast food on Tuesdays",
		evidence: "4 of 5",
		answer: "yes",
	});
}

test("a reset leaves exactly the demo goals and nothing from a rehearsal", {
	skip,
}, async () => {
	await rehearse();
	const seeded = await json("POST", "/api/demo/reset");
	assert.ok((seeded as { transactions: number }).transactions > 0);

	const seededGoals = (
		(await json("GET", "/api/goals")) as Record<string, unknown>[]
	).map(({ id: _id, ...g }) => g);
	// #269: the ski weekend's bucket, a saving goal dated to the trip.
	const bucket = seededGoals.find((g) =>
		String(g.originalWords).startsWith("Skiing in Jasná"),
	);
	assert.equal(bucket?.type, "save_toward");
	assert.deepEqual(bucket?.target, { amount: "86000", currency: "HUF" });
	assert.deepEqual(
		seededGoals
			.filter((g) => g !== bucket)
			.sort((a, b) => String(a.type).localeCompare(String(b.type))),
		[
			{
				type: "limit",
				originalWords: "spend less on delivery",
				subject: "delivery",
				cap: { amount: "10000", currency: "HUF" },
				period: "week",
			},
			// #272: the goal the Tuesday nudge speaks to.
			{
				type: "save_toward",
				originalWords: "Japan trip next summer",
				target: { amount: "300000", currency: "HUF" },
				by: "2027-07-01",
			},
		],
	);
	assert.equal(await count(moosaMessages), 0);
	assert.equal(await count(purchaseChecks), 0);
	assert.equal(await count(purchaseReflections), 0);
	assert.equal(await count(noticedHabits), 0);
});

test("two resets give the same goal and the same day", { skip }, async () => {
	await json("POST", "/api/demo/reset");
	const goals1 = await json("GET", "/api/goals");
	const day1 = await json("GET", "/api/review");

	await rehearse();
	await json("POST", "/api/demo/reset");
	assert.deepEqual(await json("GET", "/api/goals"), goals1);
	assert.deepEqual(await json("GET", "/api/review"), day1);
	// Delivery, Japan and the ski weekend's bucket (#269).
	assert.equal(await count(goals), 3);
});
