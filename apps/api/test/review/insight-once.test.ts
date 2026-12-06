// Two overlapping reviews of one day ask for the insight once (#188), against
// the local dev database with a stubbed writer. Skipped when the database
// isn't running (`pnpm db:up`). Rows are for a throwaway user.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

process.env.DATABASE_URL ??=
	"postgres://postgres:postgres@localhost:5433/moosa";
const { db, eq, sql, transactions, user } = await import("@moosa/db");
const { getDailyReview } = await import("../../src/lib/review/service");
const { insightLlm } = await import("../../src/lib/review/insight");

const online = await db.execute(sql`select 1`).then(
	() => true,
	() => false,
);
const skip = online ? false : "local database not running (pnpm db:up)";

const ME = `test-insight-once-${randomUUID()}`;
const daysAgo = (n: number) =>
	new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);
const DAY = daysAgo(2);
const realWrite = insightLlm.write;

before(async () => {
	if (!online) return;
	await db
		.insert(user)
		.values({ id: ME, name: "Insight once", email: `${ME}@example.test` });
	await db.insert(transactions).values(
		Array.from({ length: 39 }, (_, i) => ({
			userId: ME,
			amount: "2400",
			currency: "HUF",
			merchantRaw: "LIDL",
			merchantName: "Lidl",
			category: "groceries",
			occurredAt: new Date(`${daysAgo(i + 2)}T12:00:00Z`),
			source: "import" as const,
		})),
	);
});

after(async () => {
	insightLlm.write = realWrite;
	if (online) await db.delete(user).where(eq(user.id, ME));
});

test("overlapping reviews of a day share one insight call", {
	skip,
}, async () => {
	let calls = 0;
	insightLlm.write = async () => {
		calls++;
		const n = calls;
		await new Promise((r) => setTimeout(r, 500));
		// The day has no step in the draft, so none here; Lidl is the name kept.
		return `A calm day with just Lidl, take ${n === 1 ? "first" : "later"}.`;
	};

	const [a, b] = await Promise.all([
		getDailyReview(ME, DAY),
		getDailyReview(ME, DAY),
	]);

	assert.equal(calls, 1);
	assert.match(a.body.insight, /take first/);
	assert.equal(b.body.insight, a.body.insight);
});
