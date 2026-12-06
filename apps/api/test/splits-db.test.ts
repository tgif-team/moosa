import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, test } from "node:test";

process.env.DATABASE_URL ??=
	"postgres://postgres:postgres@localhost:5433/moosa";
const { db, eq, moneyIn, sql, transactions, user } = await import("@moosa/db");
const { addSplit, offersFor, removeSplit, sharesOf, splitsOf, yourPart } =
	await import("../src/lib/money/splits");

const online = await db.execute(sql`select 1`).then(
	() => true,
	() => false,
);
const skip = online ? false : "local database not running (pnpm db:up)";

const ME = `test-splits-${randomUUID()}`;
const [U1, I1, E1] = Array.from({ length: 3 }, () => randomUUID());
const NOW = new Date("2026-12-06T12:00:00Z");

const incoming = (id: string, currency: string) => ({
	id,
	userId: ME,
	refHash: `ref-${id}`,
	amount: "2335.00",
	currency,
	payerName: "Kovacs Anna",
	payerKey: "kovacsanna",
	category: null,
	occurredAt: new Date("2026-11-14T12:00:00Z"),
});

const categoryOf = async (id: string) =>
	(
		await db
			.select({ category: moneyIn.category })
			.from(moneyIn)
			.where(eq(moneyIn.id, id))
	)[0]?.category;

before(async () => {
	if (!online) return;
	await db
		.insert(user)
		.values({ id: ME, name: "Splits test", email: `${ME}@example.test` });
});

beforeEach(async () => {
	if (!online) return;
	await db.delete(transactions).where(eq(transactions.userId, ME));
	await db.delete(moneyIn).where(eq(moneyIn.userId, ME));
	await db.insert(transactions).values({
		id: U1,
		userId: ME,
		amount: "4671.00",
		currency: "HUF",
		merchantRaw: "UBER TRIP",
		merchantName: "Uber",
		category: "transport",
		occurredAt: new Date("2026-11-13T12:00:00Z"),
		source: "bank",
	});
	await db.insert(moneyIn).values([incoming(I1, "HUF"), incoming(E1, "EUR")]);
});

after(async () => {
	if (online) await db.delete(user).where(eq(user.id, ME));
	await (db.$client as { end: () => Promise<void> }).end();
});

test("a repayment lowers the purchase to the user's part and is paid back, not income", {
	skip,
}, async () => {
	assert.deepEqual(
		(await offersFor(ME, NOW)).map((o) => [
			o.moneyInId,
			o.transactionId,
			o.yours,
		]),
		[[I1, U1, "2336.00"]],
	);
	const added = await addSplit(ME, { transactionId: U1, moneyInId: I1 });
	assert.equal(added.ok, true);
	const shares = await sharesOf(ME);
	assert.equal(shares.get(U1), 233_500);
	assert.equal(await categoryOf(I1), "paid_back");
	assert.deepEqual(yourPart([{ id: U1, amount: "4671.00" }], shares), [
		{ id: U1, amount: "2336.00", paid: "4671.00" },
	]);
	assert.deepEqual(await offersFor(ME, NOW), []);
	assert.equal((await splitsOf(ME, U1)).length, 1);
});

test("another currency, too much, and the same money in twice are refused", {
	skip,
}, async () => {
	assert.deepEqual(await addSplit(ME, { transactionId: U1, moneyInId: E1 }), {
		ok: false,
		reason: "currency",
	});
	assert.equal(
		(await addSplit(ME, { transactionId: U1, moneyInId: I1 })).ok,
		true,
	);
	assert.deepEqual(
		await addSplit(ME, { transactionId: U1, amount: "2400.00" }),
		{
			ok: false,
			reason: "too_much",
		},
	);
	assert.deepEqual(await addSplit(ME, { transactionId: U1, moneyInId: I1 }), {
		ok: false,
		reason: "already",
	});
	assert.deepEqual(
		await addSplit(ME, { transactionId: U1, moneyInId: I1, amount: "10.00" }),
		{ ok: false, reason: "bad" },
	);
	assert.deepEqual(await addSplit(ME, { transactionId: U1 }), {
		ok: false,
		reason: "bad",
	});
	assert.deepEqual(
		await addSplit("someone-else", { transactionId: U1, amount: "10.00" }),
		{ ok: false, reason: "not_found" },
	);
});

test("removing a split gives the purchase back in full and the money in its old category", {
	skip,
}, async () => {
	const added = await addSplit(ME, { transactionId: U1, moneyInId: I1 });
	assert.ok(added.ok);
	assert.deepEqual(await removeSplit(ME, added.splitId), {
		ok: true,
		split: { transactionId: U1, moneyInId: I1, amount: "2335.00" },
	});
	assert.equal((await sharesOf(ME)).size, 0);
	assert.equal(await categoryOf(I1), null);
	assert.deepEqual(await removeSplit(ME, added.splitId), { ok: false });
});

test("the user's part keeps the sign and never passes zero", () => {
	const shares = new Map([["a", 233_500]]);
	assert.equal(
		yourPart([{ id: "a", amount: "-4671.00" }], shares)[0].amount,
		"-2336.00",
	);
	assert.deepEqual(yourPart([{ id: "a", amount: "1000.00" }], shares), [
		{ id: "a", amount: "0.00", paid: "1000.00" },
	]);
	assert.deepEqual(yourPart([{ id: "b", amount: "1000.00" }], shares), [
		{ id: "b", amount: "1000.00" },
	]);
});
