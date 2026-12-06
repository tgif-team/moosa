import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, test } from "node:test";

process.env.DATABASE_URL ??=
	"postgres://postgres:postgres@localhost:5433/moosa";
const { db, eq, moneyIn, paymentGroups, sql, transactions, user } =
	await import("@moosa/db");
const {
	groupDetail,
	groupsFor,
	learnedPairs,
	paymentDetail,
	splitHint,
	splitOffers,
	suggestPurpose,
} = await import("../src/lib/money/payment-reads");
const { setPurpose } = await import("../src/lib/money/payments");
const { addSplit } = await import("../src/lib/money/splits");

const online = await db.execute(sql`select 1`).then(
	() => true,
	() => false,
);
const skip = online ? false : "local database not running (pnpm db:up)";

const ME = `test-payment-reads-${randomUUID()}`;
const OTHER = `test-payment-reads-other-${randomUUID()}`;
const NOW = new Date("2026-12-06T12:00:00Z");

const purchase = (
	amount: string,
	merchantName: string,
	occurredAt: string,
	source: "bank" | "seed" = "bank",
) => ({
	id: randomUUID(),
	userId: ME,
	amount,
	currency: "HUF",
	merchantRaw: merchantName.toUpperCase(),
	merchantName,
	category: "shopping",
	occurredAt: new Date(occurredAt),
	source,
});

const earlier = [
	{
		key: "b",
		amount: "3500",
		currency: "HUF",
		category: "restaurant",
		occurredAt: new Date("2026-11-28T12:00:00Z"),
	},
	{
		key: "b",
		amount: "12000",
		currency: "HUF",
		category: "entertainment",
		occurredAt: new Date("2026-11-20T12:00:00Z"),
	},
];

test("a split hint names the purchase's weekday and name", () => {
	assert.equal(
		splitHint({
			moneyInId: randomUUID(),
			transactionId: randomUUID(),
			part: "half",
			learned: false,
			yours: { amount: "2336.00", currency: "HUF" },
			purchase: {
				name: "Uber",
				paid: { amount: "4671.00", currency: "HUF" },
				occurredAt: "2026-11-13T12:00:00.000Z",
			},
			back: {
				from: "Kovacs Anna",
				amount: { amount: "2335.00", currency: "HUF" },
				occurredAt: "2026-11-14T12:00:00.000Z",
			},
		}),
		"Paid back for Friday's Uber?",
	);
});

test("a suggestion follows the nearest earlier amount, then the answer, else nothing", () => {
	const near = suggestPurpose(
		{ key: "b", amount: "4000", currency: "HUF" },
		earlier,
		"transfer",
	);
	assert.equal(near?.category, "restaurant");
	assert.ok(near?.why.startsWith("Like your 3"));
	assert.equal(near?.why, "Like your 3 500 Ft to them on 28 Nov");
	assert.deepEqual(
		suggestPurpose(
			{ key: "b", amount: "40000", currency: "HUF" },
			earlier,
			"transfer",
		),
		{ category: "transfer", why: "Your answer for them" },
	);
	assert.equal(
		suggestPurpose(
			{ key: "b", amount: "40000", currency: "HUF" },
			earlier,
			null,
		),
		null,
	);
	assert.equal(
		suggestPurpose(
			{ key: "b", amount: "4000", currency: "EUR" },
			earlier,
			null,
		),
		null,
	);
});

test("a tie in amount takes the newer payment", () => {
	const tie = suggestPurpose(
		{ key: "b", amount: "4000", currency: "HUF" },
		[
			{ ...earlier[0], amount: "3500", category: "groceries" },
			{
				...earlier[0],
				amount: "4500",
				category: "bars",
				occurredAt: new Date("2026-11-30T12:00:00Z"),
			},
		],
		null,
	);
	assert.equal(tie?.category, "bars");
});

before(async () => {
	if (!online) return;
	await db.insert(user).values([
		{ id: ME, name: "Payment reads test", email: `${ME}@example.test` },
		{ id: OTHER, name: "Payment reads other", email: `${OTHER}@example.test` },
	]);
});

beforeEach(async () => {
	if (!online) return;
	await db.delete(transactions).where(eq(transactions.userId, ME));
	await db.delete(moneyIn).where(eq(moneyIn.userId, ME));
	await db.delete(paymentGroups).where(eq(paymentGroups.userId, ME));
});

after(async () => {
	if (online) {
		await db.delete(user).where(eq(user.id, ME));
		await db.delete(user).where(eq(user.id, OTHER));
	}
	await (db.$client as { end: () => Promise<void> }).end();
});

test("a trip adds up its payments at the user's part, and is only its owner's", {
	skip,
}, async () => {
	const rows = [
		purchase("20000.00", "Ski pass", "2026-11-20T09:00:00Z"),
		purchase("30000.00", "Hotel", "2026-11-21T09:00:00Z"),
		purchase("72000.00", "Chalet", "2026-11-22T09:00:00Z"),
	];
	await db.insert(transactions).values(rows);
	for (const r of rows)
		await setPurpose(ME, "out", r.id, { group: "Ski trip" });
	assert.ok(
		(await addSplit(ME, { transactionId: rows[2].id, amount: "36000.00" })).ok,
	);
	const groups = await groupsFor(ME);
	assert.deepEqual(
		groups.map((g) => ({ name: g.name, count: g.count, totals: g.totals })),
		[
			{
				name: "Ski trip",
				count: 3,
				totals: [{ amount: "86000.00", currency: "HUF" }],
			},
		],
	);
	assert.equal(groups[0].from, "2026-11-20T09:00:00.000Z");
	assert.equal(groups[0].to, "2026-11-22T09:00:00.000Z");
	const detail = await groupDetail(ME, groups[0].id);
	assert.deepEqual(
		detail?.payments.map((p) => [p.name, p.money.amount]),
		[
			["Chalet", "36000.00"],
			["Hotel", "30000.00"],
			["Ski pass", "20000.00"],
		],
	);
	const [theirs] = await db
		.insert(paymentGroups)
		.values({ userId: OTHER, name: "Ski trip" })
		.returning({ id: paymentGroups.id });
	assert.equal(await groupDetail(ME, theirs.id), null);
	const split = (await paymentDetail(ME, rows[2].id))?.split;
	assert.deepEqual(split?.paid, { amount: "72000.00", currency: "HUF" });
	assert.deepEqual(
		split?.others.map((o) => [o.amount.amount, o.from, o.at]),
		[["36000.00", null, null]],
	);
});

test("a group with no payments is not listed", { skip }, async () => {
	await db.insert(paymentGroups).values({ userId: ME, name: "Empty" });
	assert.deepEqual(await groupsFor(ME), []);
});

test("a seeded shop purchase has a detail, with Gift once and the suggestion first", {
	skip,
}, async () => {
	const old = purchase("4500.00", "Decathlon", "2026-11-28T12:00:00Z", "seed");
	const fresh = purchase(
		"5000.00",
		"Decathlon",
		"2026-12-02T12:00:00Z",
		"seed",
	);
	await db.insert(transactions).values([old, fresh]);

	const plain = await paymentDetail(ME, fresh.id, NOW);
	assert.ok(plain);
	assert.equal(plain.purpose, null);
	assert.equal(plain.suggested, null);
	assert.equal(plain.split, null);
	assert.equal(plain.offer, null);
	assert.equal(plain.choices.filter((c) => c.id === "gift").length, 1);
	assert.deepEqual(plain.choices.at(-1), { id: "gift", label: "Gift" });

	await setPurpose(ME, "out", old.id, { category: "fitness" });
	const guessed = await paymentDetail(ME, fresh.id, NOW);
	assert.deepEqual(guessed?.suggested, {
		category: "fitness",
		why: "Like your 4 500 Ft to them on 28 Nov",
	});
	assert.equal(guessed?.choices[0].id, "fitness");
	assert.equal(guessed?.choices.filter((c) => c.id === "gift").length, 1);
	assert.equal(guessed?.choices.filter((c) => c.id === "fitness").length, 1);

	await setPurpose(ME, "out", fresh.id, { category: "gift", group: "Xmas" });
	const own = await paymentDetail(ME, fresh.id, NOW);
	assert.equal(own?.suggested, null);
	assert.equal(own?.purpose?.category, "gift");
	assert.equal(own?.purpose?.group?.name, "Xmas");
	assert.equal(own?.choices[0].id, "gift");
	assert.equal(own?.choices.filter((c) => c.id === "gift").length, 1);

	assert.equal(await paymentDetail(OTHER, fresh.id, NOW), null);
});

test("an offer carries the real names for the phone, and a confirmed one is learned", {
	skip,
}, async () => {
	const uber = {
		...purchase("4671.00", "Uber", "2026-12-04T12:00:00Z"),
		category: "transport",
	};
	await db.insert(transactions).values(uber);
	const back = randomUUID();
	await db.insert(moneyIn).values({
		id: back,
		userId: ME,
		refHash: `ref-${back}`,
		amount: "2335.00",
		currency: "HUF",
		payerName: "Kovacs Anna",
		payerKey: "kovacsanna",
		category: null,
		occurredAt: new Date("2026-12-05T12:00:00Z"),
	});
	const [offer] = await splitOffers(ME, NOW);
	assert.deepEqual(
		{
			name: offer?.purchase.name,
			from: offer?.back.from,
			yours: offer?.yours,
			part: offer?.part,
		},
		{
			name: "Uber",
			from: "Kovacs Anna",
			yours: { amount: "2336.00", currency: "HUF" },
			part: "half",
		},
	);
	assert.equal((await paymentDetail(ME, uber.id, NOW))?.offer?.moneyInId, back);
	assert.ok(
		(await addSplit(ME, { transactionId: uber.id, moneyInId: back })).ok,
	);
	assert.deepEqual(await learnedPairs(ME), [
		{ shop: "Uber", with: "Kovacs Anna", count: 1 },
	]);
	const others = (await paymentDetail(ME, uber.id, NOW))?.split?.others;
	assert.deepEqual(
		others?.map((o) => [o.from, o.at]),
		[["Kovacs Anna", "2026-12-05T12:00:00.000Z"]],
	);
});
