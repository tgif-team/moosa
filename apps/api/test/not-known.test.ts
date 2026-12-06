import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

process.env.DATABASE_URL ??=
	"postgres://postgres:postgres@localhost:5433/moosa";
const { and, counterpartyLabels, db, eq, sql, transactions, user } =
	await import("@moosa/db");
const { saveAnswer } = await import("../src/lib/money/teach");
const { keyOf } = await import("../src/lib/money/store");
const { loadTold } = await import("../src/lib/moosa/told");
const { labelWords } = await import("../src/lib/moosa/report-load");

const online = await db.execute(sql`select 1`).then(
	() => true,
	() => false,
);
const skip = online ? false : "local database not running (pnpm db:up)";

const ME = `test-notknown-${randomUUID()}`;
const tag = randomUUID().slice(0, 8).toUpperCase();
const SHOP = `ODD SHOP ${tag}`;
const OLD = `OLD SHOP ${tag}`;

before(async () => {
	if (!online) return;
	await db
		.insert(user)
		.values({ id: ME, name: "Not known", email: `${ME}@example.test` });
	await db.insert(transactions).values(
		[SHOP, OLD].map((merchantRaw) => ({
			userId: ME,
			amount: "1000",
			currency: "HUF",
			merchantRaw,
			merchantName: merchantRaw,
			category: null,
			occurredAt: new Date(),
			source: "bank" as const,
		})),
	);
});

after(async () => {
	if (online) await db.delete(user).where(eq(user.id, ME));
	await (db.$client as { end: () => Promise<void> }).end();
});

test("saying i don't know files the shop as dont_remember with no note", {
	skip,
}, async () => {
	const key = keyOf({ merchantRaw: SHOP, merchantName: SHOP });
	const r = await saveAnswer(
		ME,
		key,
		{ direction: "out", note: "i dont know what this is" },
		{
			aiOn: async () => true,
			decide: () => {
				throw new Error("must not call");
			},
		},
	);
	assert.equal(r.ok, true, JSON.stringify(r));
	if (r.ok) assert.equal(r.saved.filed?.id, "dont_remember");
	const [row] = await db
		.select()
		.from(counterpartyLabels)
		.where(
			and(eq(counterpartyLabels.userId, ME), eq(counterpartyLabels.key, key)),
		);
	assert.equal(row?.note, null);
	assert.equal(row?.category, "dont_remember");
});

test("an old not-known label note is neither a report label nor told", {
	skip,
}, async () => {
	assert.equal(labelWords("i dont know what this is"), null);
	assert.equal(labelWords("idk"), null);
	await db.insert(counterpartyLabels).values({
		userId: ME,
		key: keyOf({ merchantRaw: OLD, merchantName: OLD }),
		direction: "out",
		category: "other",
		note: "idk",
	});
	const told = await loadTold(ME, "2026-12-06");
	assert.ok(!told.lines.some((l) => /idk/i.test(l.words)));
});
