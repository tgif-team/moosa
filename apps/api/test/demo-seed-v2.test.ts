// The v2 demo seed (#291) against the local dev database, through the real
// app: every reader the new screens use finds its rows, a second reset adds
// no copies, and the day's score is the one v1 gives. Skipped when the
// database isn't running (`pnpm db:up`).
//   pnpm --filter @moosa/api exec tsx --test test/demo-seed-v2.test.ts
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
delete process.env.DECISION_API_KEY;

const {
	buildPersonaV2,
	checkins,
	counterpartyLabels,
	db,
	eq,
	moneyIn,
	moneyQuestions,
	paymentPurposes,
	paymentSplits,
	purchaseContext,
	sql,
	teachGuesses,
	transactions,
	user,
} = await import("@moosa/db");
const { app } = await import("../src/app");
const { keyOf } = await import("../src/lib/categorise/names");

const online = await db.execute(sql`select 1`).then(
	() => true,
	() => false,
);
const skip = online ? false : "local database not running (pnpm db:up)";

const email = `test-seed-v2-${randomUUID()}@example.test`;
let me = "";
let token = "";

before(async () => {
	if (!online) return;
	const res = await app.request("/api/auth/sign-up/email", {
		method: "POST",
		headers: { "content-type": "application/json", origin: "moosa://" },
		body: JSON.stringify({ email, password: randomUUID(), name: "Seed test" }),
	});
	assert.equal(res.status, 200, await res.clone().text());
	token = res.headers.get("set-auth-token") ?? "";
	me = ((await res.json()) as { user: { id: string } }).user.id;
});

after(async () => {
	if (online) await db.delete(user).where(eq(user.id, me));
	await (db.$client as { end: () => Promise<void> }).end();
});

const json = async <T = Record<string, unknown>>(
	method: string,
	path: string,
): Promise<T> => {
	const res = await app.request(path, {
		method,
		headers: { authorization: `Bearer ${token}` },
	});
	assert.ok(res.status < 300, `${method} ${path}: ${await res.clone().text()}`);
	return (await res.json()) as T;
};

const TABLES = {
	transactions,
	moneyIn,
	checkins,
	counterpartyLabels,
	moneyQuestions,
	paymentPurposes,
	paymentSplits,
	purchaseContext,
	teachGuesses,
};

const counts = async () => {
	const out: Record<string, number> = {};
	for (const [name, table] of Object.entries(TABLES))
		out[name] = (
			await db.select().from(table).where(eq(table.userId, me))
		).length;
	return out;
};

type Ask = {
	name: string;
	direction: string;
	question: string | null;
	guess: unknown;
};

test("the seed's keys are the app's keys", () => {
	const p = buildPersonaV2();
	const keys = new Set(
		p.bankPurchases
			.map((t) => keyOf(t))
			.concat(p.moneyIn.map((m) => m.payerKey)),
	);
	for (const l of p.labels) assert.ok(keys.has(l.key), l.key);
	for (const a of p.merchantAnswers) assert.ok(keys.has(a.key), a.key);
	for (const m of p.moneyIn)
		assert.equal(
			m.payerKey,
			keyOf({ merchantName: m.payerName, merchantRaw: m.payerName }),
		);
});

test("v2 fills what the new screens read", { skip }, async () => {
	const seeded = await json<{ moneyIn: number; checkins: number }>(
		"POST",
		"/api/demo/reset",
	);
	assert.ok(seeded.moneyIn >= 7);
	assert.equal(seeded.checkins, 12);

	const asks = await json<Ask[]>("GET", "/api/money/ask");
	const names = asks.map((a) => `${a.direction} ${a.name}`).sort();
	assert.deepEqual(names, [
		"in Nagy Bence",
		"out Horváth Dóra",
		"out Kiss Ádám",
		"out Sarok Bisztró",
	]);
	for (const a of asks) {
		assert.ok(a.question, `${a.name} has its seeded question`);
		assert.ok(a.guess, `${a.name} has a guess`);
	}
	assert.equal((await counts()).teachGuesses, asks.length);

	const older = await json<{ purchases: unknown[] }>("GET", "/api/deck/older");
	assert.ok(older.purchases.length + asks.length >= 9);

	const questions = await json<
		{ id: string; offer: unknown; offerLabel: string | null }[]
	>("GET", "/api/money/questions");
	assert.equal(questions.length, 1);
	assert.match(questions[0]?.id ?? "", /^group:ai-tools\|/);
	assert.ok(questions[0]?.offer);

	const groups = await json<{ name: string; count: number }[]>(
		"GET",
		"/api/money/groups",
	);
	assert.deepEqual(
		groups.map((g) => [g.name, g.count]),
		[["Balaton weekend", 2]],
	);

	const splits = await json<unknown[]>("GET", "/api/money/splits");
	assert.equal(splits.length, 1);

	const budget = await json<{ monthly: { amount: string } | null }>(
		"GET",
		"/api/money/budget",
	);
	assert.equal(Number(budget.monthly?.amount), 90000);
});

test("a second reset adds no copies", { skip }, async () => {
	await json("POST", "/api/demo/reset");
	const first = await counts();
	await json("POST", "/api/demo/reset");
	assert.deepEqual(await counts(), first);
});

const shape = (value: unknown) =>
	JSON.stringify(value)
		.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, "id")
		.replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, "time");

type Review = {
	score: number;
	tier: unknown;
	goalCheckIns: { type: string; status: string; saved?: { amount: string } }[];
};

// #240: v2 adds her Japan pocket, so the Japan goal is tracked (on track)
// and the score may move a point; everything else stays as v1 has it.
test("v2 leaves the score and the patterns as v1 has them, with Japan tracked", {
	skip,
}, async () => {
	await json("POST", "/api/demo/reset?seed=v1");
	const v1 = [
		await json("GET", "/api/review"),
		await json("GET", "/api/patterns"),
	];
	await json("POST", "/api/demo/reset");
	const v2 = [
		await json("GET", "/api/review"),
		await json("GET", "/api/patterns"),
	];
	// #269: v2 also adds the ski weekend's bucket (a saving goal, untracked
	// in the score) and the Balaton weekend's purchases; trip days are
	// planned exceptions, so the score moves no more than v2's other data.
	const [a, b] = [v1[0] as Review, v2[0] as Review];
	assert.ok(Math.abs(a.score - b.score) <= 2, `${a.score} → ${b.score}`);
	assert.deepEqual(b.tier, a.tier);
	const japan = b.goalCheckIns.find(
		(g) => g.type === "save_toward" && g.label.startsWith("Japan"),
	);
	assert.equal(japan?.status, "on_track");
	assert.equal(japan?.saved?.amount, "70000.00");
	assert.equal(shape(v2[1]), shape(v1[1]));
});
