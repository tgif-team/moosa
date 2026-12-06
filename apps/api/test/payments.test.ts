import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, test } from "node:test";

process.env.DATABASE_URL ??=
	"postgres://postgres:postgres@localhost:5433/moosa";
const {
	and,
	counterpartyLabels,
	db,
	eq,
	inArray,
	moneyIn,
	paymentGroups,
	sql,
	transactionFlags,
	transactions,
	user,
} = await import("@moosa/db");
const { setPurpose } = await import("../src/lib/money/payments");
const { hiddenKeys, maskPeople, removeLabel, setLabel } = await import(
	"../src/lib/money/store"
);
const { keyOf } = await import("../src/lib/categorise/names");

const online = await db.execute(sql`select 1`).then(
	() => true,
	() => false,
);
const skip = online ? false : "local database not running (pnpm db:up)";

const ME = `test-payments-${randomUUID()}`;
const [A1, A2, A3, B1, S1, S2, M1, M2] = Array.from({ length: 8 }, () =>
	randomUUID(),
);
const keyOfA = keyOf({ merchantName: null, merchantRaw: "Kovacs Bence" });
const keyOfB = keyOf({ merchantName: null, merchantRaw: "Nagy Bela" });
const keyOfS = keyOf({ merchantName: null, merchantRaw: "Biotech Usa" });
const keyOfM = keyOf({ merchantName: null, merchantRaw: "Kovacs Anna" });

const purchase = (
	id: string,
	merchantRaw: string,
	category: string | null,
	source: "bank" | "seed",
) => ({
	id,
	userId: ME,
	amount: "-5000",
	currency: "HUF",
	merchantRaw,
	merchantName: null,
	category,
	occurredAt: new Date(),
	source,
});

const income = (id: string, category: string | null) => ({
	id,
	userId: ME,
	refHash: `ref-${id}`,
	amount: "5000",
	currency: "HUF",
	payerName: "Kovacs Anna",
	payerKey: keyOfM,
	category,
	occurredAt: new Date(),
});

before(async () => {
	if (!online) return;
	await db
		.insert(user)
		.values({ id: ME, name: "Payments test", email: `${ME}@example.test` });
});

beforeEach(async () => {
	if (!online) return;
	await db.delete(transactions).where(eq(transactions.userId, ME));
	await db.delete(moneyIn).where(eq(moneyIn.userId, ME));
	await db.delete(counterpartyLabels).where(eq(counterpartyLabels.userId, ME));
	await db.delete(paymentGroups).where(eq(paymentGroups.userId, ME));
	await db
		.insert(transactions)
		.values([
			purchase(A1, "Kovacs Bence", null, "bank"),
			purchase(A2, "Kovacs Bence", null, "bank"),
			purchase(B1, "Nagy Bela", "shopping", "bank"),
			purchase(S1, "Biotech Usa", "shopping", "seed"),
			purchase(S2, "Biotech Usa", "fitness", "seed"),
		]);
	await db
		.insert(transactionFlags)
		.values({ transactionId: B1, fixedCost: true });
	await db.insert(moneyIn).values(income(M1, null));
});

after(async () => {
	if (online) await db.delete(user).where(eq(user.id, ME));
	await (db.$client as { end: () => Promise<void> }).end();
});

async function categoriesOf(ids: string[]) {
	const rows = await db
		.select({ id: transactions.id, category: transactions.category })
		.from(transactions)
		.where(inArray(transactions.id, ids));
	return ids.map((id) => rows.find((r) => r.id === id)?.category);
}

async function rowOf(id: string) {
	const [row] = await db
		.select({
			category: transactions.category,
			fixedCost: transactionFlags.fixedCost,
		})
		.from(transactions)
		.leftJoin(
			transactionFlags,
			eq(transactionFlags.transactionId, transactions.id),
		)
		.where(eq(transactions.id, id));
	return row;
}

async function fullRowOf(id: string) {
	const [row] = await db
		.select()
		.from(transactions)
		.where(eq(transactions.id, id));
	return row;
}

async function labelOf(key: string) {
	const [row] = await db
		.select()
		.from(counterpartyLabels)
		.where(
			and(
				eq(counterpartyLabels.userId, ME),
				eq(counterpartyLabels.key, key),
				eq(counterpartyLabels.direction, "out"),
			),
		);
	return row;
}

async function groupCount(userId: string) {
	const rows = await db
		.select({ id: paymentGroups.id })
		.from(paymentGroups)
		.where(eq(paymentGroups.userId, userId));
	return rows.length;
}

async function incomeCategoryOf(id: string) {
	const [row] = await db
		.select({ category: moneyIn.category })
		.from(moneyIn)
		.where(eq(moneyIn.id, id));
	return row?.category;
}

test("two payments to one person carry two purposes and survive the person's answer", {
	skip,
}, async () => {
	await setPurpose(ME, "out", A1, {
		category: "restaurant",
		note: "my half of dinner",
	});
	await setPurpose(ME, "out", A2, {
		category: "entertainment",
		group: "Ski trip",
	});
	await setLabel(ME, keyOfA, {
		direction: "out",
		category: "transfer",
		note: null,
	});
	assert.deepEqual(await categoriesOf([A1, A2]), [
		"restaurant",
		"entertainment",
	]);
});

test("clearing an own category puts back what was there, flag included", {
	skip,
}, async () => {
	await setPurpose(ME, "out", B1, { category: "gift" });
	assert.deepEqual(await rowOf(B1), { category: "gift", fixedCost: false });
	const r = await setPurpose(ME, "out", B1, { category: null });
	assert.ok(r.ok && r.after === null);
	assert.deepEqual(await rowOf(B1), { category: "shopping", fixedCost: true });
});

test("a shop answer reaches seeded rows, and removing it restores them, equal ones too", {
	skip,
}, async () => {
	await setLabel(ME, keyOfS, {
		direction: "out",
		category: "fitness",
		note: null,
		shop: true,
	});
	assert.deepEqual(await categoriesOf([S1, S2]), ["fitness", "fitness"]);
	assert.equal((await hiddenKeys(ME)).has(keyOfS), false);
	await setLabel(ME, keyOfS, {
		direction: "out",
		category: "fitness",
		note: "protein",
	});
	assert.equal((await labelOf(keyOfS)).shop, true);
	await removeLabel(ME, keyOfS, "out");
	assert.deepEqual(await categoriesOf([S1, S2]), ["shopping", "fitness"]);
});

test("an own category under a person's answer keeps the bill flag for later", {
	skip,
}, async () => {
	await setLabel(ME, keyOfB, {
		direction: "out",
		category: "transfer",
		note: null,
	});
	await setPurpose(ME, "out", B1, { category: "gift" });
	await setPurpose(ME, "out", B1, { category: null });
	assert.deepEqual(await rowOf(B1), { category: "transfer", fixedCost: true });
});

test("an own category never makes a person's name visible", {
	skip,
}, async () => {
	await setPurpose(ME, "out", A1, { category: "gift" });
	assert.equal((await hiddenKeys(ME)).has(keyOfA), true);
	const [masked] = maskPeople([await fullRowOf(A1)], await hiddenKeys(ME));
	assert.equal(
		/kovacs/i.test(`${masked.merchantName} ${masked.merchantRaw}`),
		false,
	);
});

test("a group name differing by case or spaces is one group", {
	skip,
}, async () => {
	await setPurpose(ME, "out", A1, { group: "Ski trip" });
	await setPurpose(ME, "out", A2, { group: " ski TRIP " });
	assert.equal(await groupCount(ME), 1);
});

test("bad category and someone else's payment are refused", {
	skip,
}, async () => {
	assert.deepEqual(
		await setPurpose(ME, "out", A1, { category: "dont_remember" }),
		{ ok: false, reason: "bad_category" },
	);
	assert.deepEqual(await setPurpose(ME, "out", randomUUID(), { note: "x" }), {
		ok: false,
		reason: "not_found",
	});
});

test("money in keeps its own category under the payer's answer and goes back when cleared", {
	skip,
}, async () => {
	await setPurpose(ME, "in", M1, { category: "paid_back" });
	await setLabel(ME, keyOfM, {
		direction: "in",
		category: "allowance",
		note: null,
	});
	assert.equal(await incomeCategoryOf(M1), "paid_back");
	await setPurpose(ME, "in", M1, { category: null });
	assert.equal(await incomeCategoryOf(M1), "allowance");
	await removeLabel(ME, keyOfM, "in");
	assert.equal(await incomeCategoryOf(M1), null);
});

test("income that arrived under the payer's answer goes back to nothing once the answer and the own category are gone", {
	skip,
}, async () => {
	await setLabel(ME, keyOfM, {
		direction: "in",
		category: "allowance",
		note: null,
	});
	await db.insert(moneyIn).values(income(M2, "allowance"));
	await setPurpose(ME, "in", M2, { category: "paid_back" });
	await removeLabel(ME, keyOfM, "in");
	await setPurpose(ME, "in", M2, { category: null });
	assert.equal(await incomeCategoryOf(M2), null);
});

test("a purchase that arrived under the person's answer goes back to nothing once the answer and the own category are gone", {
	skip,
}, async () => {
	await setLabel(ME, keyOfA, {
		direction: "out",
		category: "transfer",
		note: null,
	});
	await db
		.insert(transactions)
		.values(purchase(A3, "Kovacs Bence", "transfer", "bank"));
	await setPurpose(ME, "out", A3, { category: "gift" });
	await removeLabel(ME, keyOfA, "out");
	await setPurpose(ME, "out", A3, { category: null });
	assert.deepEqual(await categoriesOf([A3]), [null]);
});
