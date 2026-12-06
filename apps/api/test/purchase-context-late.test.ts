// Late answers (#258/#265) against the local dev database: a purchase can be
// taught at any age, it updates Money's impulse section, but a settled day's
// score never moves. The note classifier is off (no AI key).
//   pnpm --filter @moosa/api exec tsx --test test/purchase-context-late.test.ts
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

const { db, eq, sql, transactions, user, purchaseContext } = await import(
	"@moosa/db"
);
const { todayIn } = await import("../src/lib/review/dates");
const { addDays } = await import("../src/lib/score/util");
const { getDailyReview } = await import("../src/lib/review/service");
const { getPeriod } = await import("../src/lib/period/load");
const { savePurchaseContext, deletePurchaseContext } = await import(
	"../src/lib/purchase-context/service"
);
const { CONTEXT_CLOSED_MESSAGE, CHAT_CONTEXT_CLOSED_MESSAGE } = await import(
	"../src/lib/purchase-context/rules"
);

const online = await db.execute(sql`select 1`).then(
	() => true,
	() => false,
);
const skip = online ? false : "local database not running (pnpm db:up)";

const me = `test-late-${randomUUID()}`;
const now = new Date();
const today = todayIn(now);
const old = addDays(today, -21);
const recent = addDays(today, -1);
const local = (date: string, time: string) =>
	new Date(`${date}T${time}:00+01:00`);
const ids = { old: "", oldNight: "", recent: "", settled: "" };

before(async () => {
	if (!online) return;
	await db
		.insert(user)
		.values({ id: me, name: "Late", email: `${me}@example.test` });
	const rows: (typeof transactions.$inferInsert)[] = [];
	const add = (
		date: string,
		time: string,
		amount: string,
		category: string,
	) => {
		const id = randomUUID();
		rows.push({
			id,
			userId: me,
			amount,
			currency: "HUF",
			merchantRaw: category.toUpperCase(),
			merchantName: category,
			category,
			occurredAt: local(date, time),
			source: "seed",
		});
		return id;
	};
	for (let i = 2; i <= 60; i++) {
		const d = addDays(today, -i);
		add(d, "09:00", "1000", "coffee");
		add(d, "12:30", "3000", "restaurant");
	}
	ids.old = add(old, "14:00", "9000", "clothing");
	ids.oldNight = add(addDays(today, -22), "23:20", "6000", "fast_food");
	ids.settled = add(addDays(today, -5), "23:10", "4500", "fast_food");
	ids.recent = add(recent, "23:10", "4500", "fast_food");
	await db.insert(transactions).values(rows);
});

after(async () => {
	if (online) await db.delete(user).where(eq(user.id, me));
	await (db.$client as { end: () => Promise<void> }).end();
});

const score = async (date: string) =>
	(await getDailyReview(me, date, now)).body.score;
const impulseIds = async () => {
	const p = await getPeriod(me, {
		from: addDays(today, -40),
		to: today,
		unit: "custom",
		today,
	});
	return p.impulse.rows.map((r) => r.row.id);
};

test("a 3-week-old purchase can be taught: Money moves, the settled score does not", {
	skip,
}, async () => {
	const before = await score(old);
	assert.notEqual(before, null);
	assert.ok(!(await impulseIds()).includes(ids.old));

	const r = await savePurchaseContext(
		me,
		ids.old,
		{ kind: "impulse" },
		"later",
		{ now: () => now },
	);
	assert.ok(r.ok);
	assert.equal(r.context?.late, true);
	assert.equal(r.context?.kind, "impulse");

	assert.ok((await impulseIds()).includes(ids.old), "Money sees the answer");
	assert.equal(await score(old), before, "the settled score is unchanged");
	const row = await db.query.purchaseContext.findFirst({
		where: (c, { eq }) => eq(c.transactionId, ids.old),
	});
	assert.equal(row?.scoredKind, null);

	// Changing it again keeps the score too.
	await savePurchaseContext(me, ids.old, { kind: "planned" }, "later", {
		now: () => now,
	});
	assert.equal(await score(old), before);
	assert.ok(!(await impulseIds()).includes(ids.old));
});

test("changing an answer after the day settled keeps the score; delete too", {
	skip,
}, async () => {
	const day = addDays(today, -5);
	// Answered while open (as if on the day): counts.
	const open = new Date(local(addDays(today, -5), "23:30"));
	const first = await savePurchaseContext(
		me,
		ids.settled,
		{ kind: "planned" },
		"card",
		{ now: () => open },
	);
	assert.ok(first.ok);
	assert.equal(first.context?.late, undefined);
	const settledScore = await score(day);

	const second = await savePurchaseContext(
		me,
		ids.settled,
		{ kind: "impulse" },
		"later",
		{ now: () => now },
	);
	assert.ok(second.ok);
	assert.equal(second.context?.late, true);
	const row = await db.query.purchaseContext.findFirst({
		where: (c, { eq }) => eq(c.transactionId, ids.settled),
	});
	assert.equal(row?.kind, "impulse");
	assert.equal(row?.scoredKind, "planned");
	assert.equal(await score(day), settledScore, "kind change keeps the score");

	// Undo of the late answer: row kept, emptied, score kept.
	const del = await deletePurchaseContext(me, ids.settled, {
		now: () => now,
		source: "later",
	});
	assert.ok(del.ok);
	const kept = await db.query.purchaseContext.findFirst({
		where: (c, { eq }) => eq(c.transactionId, ids.settled),
	});
	assert.equal(kept?.kind, null);
	assert.equal(kept?.scoredKind, "planned");
	assert.equal(kept?.late, true);
	assert.equal(await score(day), settledScore, "delete keeps the score");

	// A late answer with no earlier row is deleted outright.
	await savePurchaseContext(me, ids.oldNight, { kind: "treat" }, "later", {
		now: () => now,
	});
	await deletePurchaseContext(me, ids.oldNight, {
		now: () => now,
		source: "later",
	});
	const gone = await db.query.purchaseContext.findFirst({
		where: (c, { eq }) => eq(c.transactionId, ids.oldNight),
	});
	assert.equal(gone, undefined);
});

test("windows for the other sources are unchanged", { skip }, async () => {
	for (const source of ["card", "transaction"] as const) {
		const r = await savePurchaseContext(
			me,
			ids.settled,
			{ kind: "needed" },
			source,
			{ now: () => now },
		);
		assert.deepEqual(r, {
			ok: false,
			status: 400,
			error: CONTEXT_CLOSED_MESSAGE,
		});
	}
	const chat = await savePurchaseContext(
		me,
		ids.old,
		{ kind: "needed" },
		"chat",
		{ now: () => now },
	);
	assert.deepEqual(chat, {
		ok: false,
		status: 400,
		error: CHAT_CONTEXT_CLOSED_MESSAGE,
	});
	// Yesterday's purchase answered normally is not late.
	const ok = await savePurchaseContext(
		me,
		ids.recent,
		{ kind: "needed" },
		"card",
		{ now: () => now },
	);
	assert.ok(ok.ok);
	assert.equal(ok.context?.late, undefined);
	const row = await db
		.select()
		.from(purchaseContext)
		.where(eq(purchaseContext.transactionId, ids.recent));
	assert.equal(row[0]?.late, false);
	// "later" is capped at 92 days.
	const ancient = await savePurchaseContext(
		me,
		ids.old,
		{ kind: "needed" },
		"later",
		{ now: () => new Date(now.getTime() + 100 * 86_400_000) },
	);
	assert.equal(ancient.ok, false);
});

test("freezing keeps a settled day's category, and only settled days", {
	skip,
}, async () => {
	const { freezeSettledCategories } = await import("../src/lib/review/freeze");
	const { settledCategories } = await import("@moosa/db");
	const n = await freezeSettledCategories(me, [ids.settled, ids.recent], now);
	assert.equal(n, 1, "yesterday is still open");
	await db
		.update(transactions)
		.set({ category: "groceries" })
		.where(eq(transactions.id, ids.settled));
	const row = await db
		.select()
		.from(settledCategories)
		.where(eq(settledCategories.transactionId, ids.settled));
	assert.equal(row[0]?.category, "fast_food");
	const again = await freezeSettledCategories(me, [ids.settled], now);
	assert.equal(again, 0, "the first freeze wins");
	const { loadRawWindow } = await import("../src/lib/review/load");
	const raw = await loadRawWindow(me, addDays(today, -5), addDays(today, -5));
	assert.equal(
		raw.transactions.find((t) => t.id === ids.settled)?.category,
		"fast_food",
	);
});
