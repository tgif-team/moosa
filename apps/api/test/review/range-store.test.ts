// What may overwrite a stored review (#135), against the local dev database.
// Skipped when the database isn't running (`pnpm db:up`). Rows are for a
// throwaway user.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import type { DailyReview } from "@moosa/shared";

process.env.DATABASE_URL ??=
	"postgres://postgres:postgres@localhost:5433/moosa";
const { db, eq, reviewCache, sql, user } = await import("@moosa/db");
const { storeReview } = await import("../../src/lib/review/service");

const online = await db.execute(sql`select 1`).then(
	() => true,
	() => false,
);
const skip = online ? false : "local database not running (pnpm db:up)";

const ME = `test-range-store-${randomUUID()}`;
const DAY = new Date(Date.now() - 40 * 86_400_000).toISOString().slice(0, 10);

before(async () => {
	if (!online) return;
	await db
		.insert(user)
		.values({ id: ME, name: "Range store", email: `${ME}@example.test` });
});

after(async () => {
	if (online) await db.delete(user).where(eq(user.id, ME));
});

const write = (fp: string, insight: string, source: "rules" | "llm") =>
	storeReview(ME, DAY, fp, { date: DAY, insight } as DailyReview, source);

const stored = async () => {
	const [row] = await db
		.select()
		.from(reviewCache)
		.where(eq(reviewCache.userId, ME));
	return [row?.review.insight, row?.insightSource];
};

test("a rules insight does not replace the AI's for the same data", {
	skip,
}, async () => {
	await write("a", "from the AI", "llm");
	await write("a", "from the rules", "rules");
	assert.deepEqual(await stored(), ["from the AI", "llm"]);

	// Changed data: the old text no longer holds.
	await write("b", "from the rules", "rules");
	assert.deepEqual(await stored(), ["from the rules", "rules"]);

	await write("b", "from the AI", "llm");
	assert.deepEqual(await stored(), ["from the AI", "llm"]);
});
