import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

process.env.DATABASE_URL ??=
	"postgres://postgres:postgres@localhost:5433/moosa";
const { and, db, eq, merchantAnswers, sql, transactions, user } = await import(
	"@moosa/db"
);
const { categoriseStored } = await import("../src/lib/categorise/resolve");
const { asksFor, counterpartyOf, keyOf, removeLabel, setLabel } = await import(
	"../src/lib/money/store"
);

const online = await db.execute(sql`select 1`).then(
	() => true,
	() => false,
);
const skip = online ? false : "local database not running (pnpm db:up)";

const ME = `test-transfer-${randomUUID()}`;
const ONE_WORD_NAME = `Márton${randomUUID().slice(0, 8)}`;
const ONE_WORD = keyOf({
	merchantName: ONE_WORD_NAME,
	merchantRaw: ONE_WORD_NAME,
});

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
			row(ONE_WORD_NAME, "500"),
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
	assert.equal(await categoryOf(ONE_WORD_NAME), "transfer");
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

test("an unlabelled transfer person is unknown on the payment screen and keeps its guess", {
	skip,
}, async () => {
	const OTHER = `test-transfer-of-${randomUUID()}`;
	const now = Date.now() - 3_600_000;
	const at = (days: number) => new Date(now - days * 86_400_000);
	await db
		.insert(user)
		.values({ id: OTHER, name: "Of test", email: `${OTHER}@example.test` });
	try {
		await db.insert(transactions).values(
			[7, 14, 21].map((days) => ({
				userId: OTHER,
				amount: "5000",
				currency: "HUF",
				...named("PIZZA PLACE KFT"),
				category: "restaurant",
				occurredAt: at(days),
				source: "bank" as const,
			})),
		);
		const [friend] = await db
			.insert(transactions)
			.values({
				userId: OTHER,
				amount: "5000",
				currency: "HUF",
				...named("Szabó Péter"),
				category: null,
				occurredAt: at(0),
				source: "bank",
			})
			.returning({ id: transactions.id });
		const id = friend?.id as string;
		const key = keyOf(named("Szabó Péter"));
		await categoriseStored(OTHER);
		const of = await counterpartyOf(OTHER, id);
		assert.equal(of?.unknown, true);
		assert.equal(of?.label, null);
		assert.equal(of?.guess?.category, "restaurant");
		const ask = (await asksFor(OTHER)).find((a) => a.key === key);
		assert.equal(ask?.guess?.category, "restaurant");
		await setLabel(OTHER, key, {
			direction: "out",
			category: "rent",
			note: null,
			goalId: null,
		});
		const labelled = await counterpartyOf(OTHER, id);
		assert.equal(labelled?.unknown, false);
		assert.equal(labelled?.label?.category, "rent");
		assert.equal(labelled?.guess, null);
	} finally {
		await db.delete(user).where(eq(user.id, OTHER));
	}
});
