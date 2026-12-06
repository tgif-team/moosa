import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

process.env.DATABASE_URL ??=
	"postgres://postgres:postgres@localhost:5433/moosa";
const { and, db, eq, merchantAnswers, sql, transactions, user } = await import(
	"@moosa/db"
);
const { categoriseStored } = await import("../src/lib/categorise/resolve");
const { asksFor, keyOf, removeLabel, setLabel } = await import(
	"../src/lib/money/store"
);

const online = await db.execute(sql`select 1`).then(
	() => true,
	() => false,
);
const skip = online ? false : "local database not running (pnpm db:up)";

const ME = `test-transfer-${randomUUID()}`;
const ONE_WORD = "marton";

const named = (raw: string) => ({ merchantName: raw, merchantRaw: raw });

before(async () => {
	if (!online) return;
	await db
		.insert(user)
		.values({ id: ME, name: "Transfer test", email: `${ME}@example.test` });
	const late = new Date();
	late.setHours(23, 10, 0, 0);
	const row = (raw: string, amount: string, occurredAt = new Date()) => ({
		userId: ME,
		amount,
		currency: "HUF",
		...named(raw),
		category: null,
		occurredAt,
		source: "bank" as const,
	});
	await db
		.insert(transactions)
		.values([
			row("Márton Kiss", "1", late),
			row("Kovács Anna", "140000"),
			row("LIDL", "4000"),
			row("ODDSHOP KFT", "2000"),
			row("Márton", "500"),
		]);
	await db
		.insert(merchantAnswers)
		.values({ key: ONE_WORD, category: null, confidence: 0, person: true })
		.onConflictDoUpdate({
			target: merchantAnswers.key,
			set: { category: null, person: true },
		});
});

after(async () => {
	if (online) {
		await db.delete(user).where(eq(user.id, ME));
		await db.delete(merchantAnswers).where(eq(merchantAnswers.key, ONE_WORD));
	}
	await (db.$client as { end: () => Promise<void> }).end();
});

const categoryOf = async (raw: string) =>
	(
		await db
			.select({ category: transactions.category })
			.from(transactions)
			.where(
				and(eq(transactions.userId, ME), eq(transactions.merchantRaw, raw)),
			)
	)[0]?.category;

test("payments to people become transfer, shops do not", {
	skip,
}, async () => {
	assert.equal(await categoriseStored(ME), 4);
	assert.equal(await categoryOf("Márton Kiss"), "transfer");
	assert.equal(await categoryOf("Kovács Anna"), "transfer");
	assert.equal(await categoryOf("Márton"), "transfer");
	assert.equal(await categoryOf("LIDL"), "groceries");
	assert.equal(await categoryOf("ODDSHOP KFT"), null);
});

test("an unlabelled transfer person is still asked about", {
	skip,
}, async () => {
	const keys = (await asksFor(ME)).map((a) => a.key);
	assert.ok(keys.includes(keyOf(named("Kovács Anna"))));
});

test("a label overrides transfer and undo brings it back", {
	skip,
}, async () => {
	const key = keyOf(named("Kovács Anna"));
	await setLabel(ME, key, {
		direction: "out",
		category: "rent",
		note: null,
		goalId: null,
	});
	assert.equal(await categoryOf("Kovács Anna"), "rent");
	assert.ok(!(await asksFor(ME)).some((a) => a.key === key));
	await removeLabel(ME, key, "out");
	await categoriseStored(ME);
	assert.equal(await categoryOf("Kovács Anna"), "transfer");
});
