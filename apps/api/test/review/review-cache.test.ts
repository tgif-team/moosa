import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

process.env.DATABASE_URL ??=
	"postgres://postgres:postgres@localhost:5433/moosa";
const { db, eq, reviewCache, sql, transactions, user } = await import(
	"@moosa/db"
);
const { getReviewDays, storeDays } = await import(
	"../../src/lib/review/service"
);

const online = await db.execute(sql`select 1`).then(
	() => true,
	() => false,
);
const skip = online ? false : "local database not running (pnpm db:up)";

const ME = `test-review-cache-${randomUUID()}`;
const daysAgo = (n: number) =>
	new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);
const DAY = daysAgo(2);

const rowFor = async (date: string) => {
	const rows = await db
		.select()
		.from(reviewCache)
		.where(eq(reviewCache.userId, ME));
	return rows.find((r) => r.date === date);
};

before(async () => {
	if (!online) return;
	await db
		.insert(user)
		.values({ id: ME, name: "Review cache test", email: `${ME}@example.test` });
	await db.insert(transactions).values(
		[0, 1, 2].map((i) => ({
			userId: ME,
			amount: "2400",
			currency: "HUF",
			merchantRaw: "LIDL",
			merchantName: "Lidl",
			category: "groceries",
			occurredAt: new Date(`${DAY}T1${i}:00:00Z`),
			source: "import" as const,
		})),
	);
});

after(async () => {
	if (online) await db.delete(user).where(eq(user.id, ME));
	await (db.$client as { end: () => Promise<void> }).end();
});

async function seedAiRow() {
	await db.delete(reviewCache).where(eq(reviewCache.userId, ME));
	await getReviewDays(ME, DAY, DAY);
	await db.execute(
		sql`update review_cache set insight_source = 'llm', review = jsonb_set(review, '{insight}', '"AI words"') where user_id = ${ME}`,
	);
	const row = await rowFor(DAY);
	assert.ok(row);
	return row;
}

test("a rules write keeps an AI insight for the same inputs", {
	skip,
}, async () => {
	const row = await seedAiRow();
	await storeDays(ME, [
		{
			date: DAY,
			fingerprint: row.fingerprint,
			review: { ...row.review, insight: "rules words" } as never,
			insightSource: "rules",
		},
	]);
	const after = await rowFor(DAY);
	assert.equal(after?.insightSource, "llm");
	assert.equal(after?.review.insight, "AI words");
});

test("a rules write with new inputs replaces an AI insight", {
	skip,
}, async () => {
	const row = await seedAiRow();
	await storeDays(ME, [
		{
			date: DAY,
			fingerprint: "other",
			review: row.review as never,
			insightSource: "rules",
		},
	]);
	const after = await rowFor(DAY);
	assert.equal(after?.insightSource, "rules");
	assert.equal(after?.fingerprint, "other");
});

test("a 28-day range stores every day in one go", { skip }, async () => {
	await db.delete(reviewCache).where(eq(reviewCache.userId, ME));
	const first = await getReviewDays(ME, daysAgo(27), daysAgo(0));
	assert.equal(first.days.length, 28);
	const dates = first.days.map((d) => d.review.date);
	assert.deepEqual(dates, [...dates].sort());
	assert.equal(new Set(dates).size, 28);
	assert.equal(first.misses, 28);
	const rows = await db
		.select()
		.from(reviewCache)
		.where(eq(reviewCache.userId, ME));
	assert.equal(rows.length, 28);
	const second = await getReviewDays(ME, daysAgo(27), daysAgo(0));
	assert.equal(second.hits, 28);
});
