import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, test } from "node:test";
import type {
	CreateGoal,
	Goal,
	MoosaAction,
	PatternVerdict,
	PurchaseContextKind,
} from "@moosa/shared";

process.env.DATABASE_URL ??=
	"postgres://postgres:postgres@localhost:5433/moosa";
const {
	and,
	budgets,
	checkins,
	counterpartyLabels,
	db,
	eq,
	inArray,
	moneyIn,
	paymentGroups,
	paymentPurposes,
	purchaseContext,
	sql,
	transactions,
	user,
} = await import("@moosa/db");
const { ACT_FAILED, PURCHASE_GONE, applyAction, shopLike, stampOf, stateOf } =
	await import("../../src/lib/moosa/actions");
const { keyOf } = await import("../../src/lib/categorise/names");
const { todayIn } = await import("../../src/lib/review/dates");
const { addDays } = await import("../../src/lib/score/util");

const online = await db.execute(sql`select 1`).then(
	() => true,
	() => false,
);
const skip = online ? false : "local database not running (pnpm db:up)";

const ME = `test-actions-${randomUUID()}`;
const OTHER = `test-actions-other-${randomUUID()}`;
const [A1, A2, A3, S1, S2, S3, U1, M1, X1] = Array.from({ length: 9 }, () =>
	randomUUID(),
);
const keyOfA = keyOf({ merchantName: null, merchantRaw: "Kovacs Bence" });
const keyOfS = keyOf({ merchantName: null, merchantRaw: "Biotech Usa" });
const keyOfM = "kovacsanna";
const NOW = new Date();
const TODAY = todayIn(NOW);

const purchase = (
	id: string,
	merchantRaw: string,
	category: string | null,
	source: "bank" | "seed",
	userId = ME,
) => ({
	id,
	userId,
	amount: "5000.00",
	currency: "HUF",
	merchantRaw,
	merchantName: null,
	category,
	occurredAt: NOW,
	source,
});

const seen: unknown[] = [];
const apply = async (...args: Parameters<typeof applyAction>) => {
	const r = await applyAction(...args);
	seen.push(r);
	return r;
};

before(async () => {
	if (!online) return;
	await db.insert(user).values([
		{ id: ME, name: "Actions test", email: `${ME}@example.test` },
		{ id: OTHER, name: "Actions other", email: `${OTHER}@example.test` },
	]);
	await db
		.insert(transactions)
		.values(purchase(X1, "Kovacs Bence", null, "bank", OTHER));
});

beforeEach(async () => {
	if (!online) return;
	await db.delete(transactions).where(eq(transactions.userId, ME));
	await db.delete(moneyIn).where(eq(moneyIn.userId, ME));
	await db.delete(counterpartyLabels).where(eq(counterpartyLabels.userId, ME));
	await db.delete(paymentGroups).where(eq(paymentGroups.userId, ME));
	await db.delete(checkins).where(eq(checkins.userId, ME));
	await db.delete(budgets).where(eq(budgets.userId, ME));
	await db.insert(transactions).values([
		purchase(A1, "Kovacs Bence", null, "bank"),
		purchase(A2, "Kovacs Bence", null, "bank"),
		purchase(A3, "Kovacs Bence", null, "bank"),
		purchase(S1, "Biotech Usa", "shopping", "seed"),
		purchase(S2, "Biotech Usa", "shopping", "seed"),
		purchase(S3, "Biotech Usa", "shopping", "seed"),
		{
			...purchase(U1, "UBER TRIP", "transport", "bank"),
			merchantName: "Uber",
			amount: "4671.00",
		},
	]);
	await db.insert(moneyIn).values({
		id: M1,
		userId: ME,
		refHash: `ref-${M1}`,
		amount: "2335.00",
		currency: "HUF",
		payerName: "Kovacs Anna",
		payerKey: keyOfM,
		category: null,
		occurredAt: NOW,
	});
});

after(async () => {
	if (online) await db.delete(user).where(inArray(user.id, [ME, OTHER]));
	await (db.$client as { end: () => Promise<void> }).end();
});

async function categoriesOf(ids: string[]) {
	const rows = await db
		.select({ id: transactions.id, category: transactions.category })
		.from(transactions)
		.where(inArray(transactions.id, ids));
	return ids.map((id) => rows.find((r) => r.id === id)?.category);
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

test("payment_set: apply, then its undo, leaves the state as before", {
	skip,
}, async () => {
	const action = {
		type: "payment_set",
		side: "out",
		id: A1,
		category: "fitness",
		group: "Gym",
	} as const;
	const before = await stateOf(ME, action);
	const applied = await apply(ME, action, null);
	assert.ok(applied.ok && applied.undo);
	assert.match(applied.body, /Fitness/);
	const undone = await apply(ME, applied.undo, null);
	assert.ok(undone.ok);
	assert.deepEqual(await stateOf(ME, action), before);
	assert.deepEqual(await categoriesOf([A1]), ["transfer"]);
});

test("payment_set on someone else's payment changes nothing", {
	skip,
}, async () => {
	assert.deepEqual(
		await apply(
			ME,
			{ type: "payment_set", side: "out", id: X1, category: "gift" },
			null,
		),
		{ ok: false, body: PURCHASE_GONE, undo: null },
	);
	const rows = await db
		.select()
		.from(paymentPurposes)
		.where(eq(paymentPurposes.transactionId, X1));
	assert.equal(rows.length, 0);
});

test("a purchase deleted while its card is open is gone and nothing is written", {
	skip,
}, async () => {
	const actions: MoosaAction[] = [
		{ type: "payment_set", side: "out", id: A2, category: "gift" },
		{ type: "split", transactionId: A2, moneyInId: M1, amount: null },
		{
			type: "rule_set",
			like: { side: "out", id: A2 },
			category: "gift",
			note: null,
		},
	];
	for (const action of actions) await stateOf(ME, action);
	await db.delete(transactions).where(eq(transactions.id, A2));
	for (const action of actions)
		assert.deepEqual(await apply(ME, action, null), {
			ok: false,
			body: PURCHASE_GONE,
			undo: null,
		});
	assert.equal(await labelOf(keyOfA), undefined);
	const [income] = await db
		.select({ category: moneyIn.category })
		.from(moneyIn)
		.where(eq(moneyIn.id, M1));
	assert.equal(income?.category, null);
});

test("rule_set: a person's payment stores shop false, a shop's stores shop true", {
	skip,
}, async () => {
	await apply(
		ME,
		{
			type: "rule_set",
			like: { side: "out", id: A1 },
			category: "gift",
			note: null,
		},
		null,
	);
	assert.equal((await labelOf(keyOfA))?.shop, false);
	await apply(
		ME,
		{
			type: "rule_set",
			like: { side: "out", id: S1 },
			category: "fitness",
			note: null,
		},
		null,
	);
	assert.equal((await labelOf(keyOfS))?.shop, true);
});

test("a bank payment with a spending category is a shop, whatever its name looks like", {
	skip,
}, async () => {
	const [shop, demo, person, sent] = Array.from({ length: 4 }, () =>
		randomUUID(),
	);
	await db
		.insert(transactions)
		.values([
			purchase(shop, "Espresso Embassy", "coffee", "bank"),
			purchase(demo, "Espresso Embassy", "coffee", "seed"),
			purchase(person, "Nagy Anna", null, "bank"),
			purchase(sent, "Szabo Peter", "transfer", "bank"),
		]);
	assert.equal(await shopLike(ME, shop), true);
	assert.equal(await shopLike(ME, demo), true);
	assert.equal(await shopLike(ME, person), false);
	assert.equal(await shopLike(ME, sent), false);
});

test("rule_set: apply, then its undo, leaves the state as before", {
	skip,
}, async () => {
	const action = {
		type: "rule_set",
		like: { side: "out", id: S1 },
		category: "fitness",
		note: null,
	} as const;
	const before = await stateOf(ME, action);
	const applied = await apply(ME, action, null);
	assert.ok(applied.ok && applied.undo);
	assert.equal(
		applied.body,
		"Done. 3 payments changed, and new ones will follow.",
	);
	assert.deepEqual(await categoriesOf([S1, S2, S3]), [
		"fitness",
		"fitness",
		"fitness",
	]);
	const undone = await apply(ME, applied.undo, null);
	assert.equal(undone.body, "Done. That answer is gone.");
	assert.deepEqual(await stateOf(ME, action), before);
	assert.deepEqual(await categoriesOf([S1, S2, S3]), [
		"shopping",
		"shopping",
		"shopping",
	]);
});

test("rule_set with empty category keeps the words", { skip }, async () => {
	const words = {
		type: "rule_set",
		like: { side: "out", id: A1 },
		category: "",
		note: "Bence is my brother",
	} as const;
	const applied = await apply(ME, words, null);
	assert.ok(applied.ok && applied.undo);
	assert.equal(applied.body, "Done. I'll remember that.");
	const label = await labelOf(keyOfA);
	assert.equal(label?.category, null);
	assert.equal(label?.note, "Bence is my brother");
	await apply(ME, applied.undo, null);
	assert.equal(await labelOf(keyOfA), undefined);
});

test("rule_set with empty category: its undo restores the earlier label", {
	skip,
}, async () => {
	await apply(
		ME,
		{
			type: "rule_set",
			like: { side: "out", id: A1 },
			category: "gift",
			note: "birthday money",
		},
		null,
	);
	const applied = await apply(
		ME,
		{
			type: "rule_set",
			like: { side: "out", id: A1 },
			category: "",
			note: "Bence is my brother",
		},
		null,
	);
	assert.ok(applied.ok && applied.undo);
	assert.equal((await labelOf(keyOfA))?.category, null);
	assert.deepEqual(await categoriesOf([A1, A2, A3]), [
		"transfer",
		"transfer",
		"transfer",
	]);
	await apply(ME, applied.undo, null);
	const label = await labelOf(keyOfA);
	assert.equal(label?.category, "gift");
	assert.equal(label?.note, "birthday money");
	assert.deepEqual(await categoriesOf([A1, A2, A3]), ["gift", "gift", "gift"]);
});

test("words about a person who already has a category keep that category", {
	skip,
}, async () => {
	await apply(
		ME,
		{
			type: "rule_set",
			like: { side: "out", id: A1 },
			category: "gift",
			note: "birthday money",
		},
		null,
	);
	const applied = await apply(
		ME,
		{
			type: "rule_set",
			like: { side: "out", id: A1 },
			category: "gift",
			note: "Bence is my brother",
		},
		null,
	);
	assert.ok(applied.ok && applied.undo);
	assert.equal(applied.body, "Done. I'll remember that.");
	const label = await labelOf(keyOfA);
	assert.equal(label?.category, "gift");
	assert.equal(label?.note, "Bence is my brother");
	assert.deepEqual(await categoriesOf([A1, A2, A3]), ["gift", "gift", "gift"]);
	await apply(ME, applied.undo, null);
	assert.equal((await labelOf(keyOfA))?.note, "birthday money");
});

test("rule_set with empty category over earlier words: its undo restores the old words", {
	skip,
}, async () => {
	const words = (note: string) =>
		({
			type: "rule_set",
			like: { side: "out", id: A1 },
			category: "",
			note,
		}) as const;
	await apply(ME, words("Bence is my brother"), null);
	const applied = await apply(ME, words("Bence lends me money"), null);
	assert.ok(applied.ok && applied.undo);
	assert.equal((await labelOf(keyOfA))?.note, "Bence lends me money");
	await apply(ME, applied.undo, null);
	const label = await labelOf(keyOfA);
	assert.equal(label?.category, null);
	assert.equal(label?.note, "Bence is my brother");
});

test("a categorised rule over earlier words: its undo restores the words-only label", {
	skip,
}, async () => {
	await apply(
		ME,
		{
			type: "rule_set",
			like: { side: "out", id: A1 },
			category: "",
			note: "Bence is my brother",
		},
		null,
	);
	const applied = await apply(
		ME,
		{
			type: "rule_set",
			like: { side: "out", id: A1 },
			category: "gift",
			note: null,
		},
		null,
	);
	assert.ok(applied.ok && applied.undo);
	assert.equal((await labelOf(keyOfA))?.category, "gift");
	await apply(ME, applied.undo, null);
	const label = await labelOf(keyOfA);
	assert.equal(label?.category, null);
	assert.equal(label?.note, "Bence is my brother");
	assert.deepEqual(await categoriesOf([A1, A2, A3]), [
		"transfer",
		"transfer",
		"transfer",
	]);
});

test("a person's own category offers no rule, and a rule after it still hides them", {
	skip,
}, async () => {
	const set = await apply(
		ME,
		{ type: "payment_set", side: "out", id: A1, category: "gift" },
		null,
	);
	assert.ok(set.ok);
	assert.equal(set.followUps, undefined);
	await apply(
		ME,
		{
			type: "rule_set",
			like: { side: "out", id: A1 },
			category: "gift",
			note: null,
		},
		null,
	);
	assert.equal((await labelOf(keyOfA))?.shop, false);
});

test("a shop's own category offers the same for its other purchases; a person's does not", {
	skip,
}, async () => {
	const shop = await apply(
		ME,
		{ type: "payment_set", side: "out", id: S1, category: "fitness" },
		null,
	);
	assert.deepEqual(shop.followUps, [
		{
			body: "Do the same for the others?",
			title: "Everything at Biotech USA",
			detail: "2 other purchases become Fitness, and new ones too.",
			confirm: "Apply",
			action: {
				type: "rule_set",
				like: { side: "out", id: S1 },
				category: "fitness",
				note: null,
			},
		},
	]);
	const person = await apply(
		ME,
		{ type: "payment_set", side: "out", id: A1, category: "fitness" },
		null,
	);
	assert.ok(person.ok);
	assert.equal(person.followUps, undefined);
});

test("split: apply, then its undo, leaves the state as before", {
	skip,
}, async () => {
	const action = {
		type: "split",
		transactionId: U1,
		moneyInId: M1,
		amount: null,
	} as const;
	const before = await stateOf(ME, action);
	const applied = await apply(ME, action, null);
	assert.ok(applied.ok && applied.undo);
	assert.equal(
		applied.body,
		"Done. Uber · 4 671 Ft · today counts as 2 336 Ft now.",
	);
	assert.deepEqual(await apply(ME, action, null), {
		ok: false,
		body: "That one is already counted at your part.",
		undo: null,
	});
	const undone = await apply(ME, applied.undo, null);
	assert.equal(
		undone.body,
		"Done. Uber · 4 671 Ft · today counts in full again.",
	);
	assert.deepEqual(await stateOf(ME, action), before);
	assert.deepEqual(await apply(ME, applied.undo, null), {
		ok: false,
		body: "That split is already gone.",
		undo: null,
	});
});

test("group_set: apply, then its undo, leaves the state as before", {
	skip,
}, async () => {
	const [group] = await db
		.insert(paymentGroups)
		.values([
			{ userId: ME, name: "Ski trip" },
			{ userId: ME, name: "Alps" },
		])
		.returning({ id: paymentGroups.id });
	assert.ok(group);
	const action = {
		type: "group_set",
		groupId: group.id,
		name: "Alps 2027",
	} as const;
	const before = await stateOf(ME, action);
	const applied = await apply(ME, action, null);
	assert.ok(applied.ok && applied.undo);
	assert.equal(applied.body, "Done. It's called Alps 2027 now.");
	const undone = await apply(ME, applied.undo, null);
	assert.ok(undone.ok);
	assert.deepEqual(await stateOf(ME, action), before);
	assert.deepEqual(await apply(ME, { ...action, name: " alps " }, null), {
		ok: false,
		body: "You already have a group with that name.",
		undo: null,
	});
});

test("checkin_set: apply, then its undo, leaves the state as before", {
	skip,
}, async () => {
	const action = {
		type: "checkin_set",
		date: addDays(TODAY, -1),
		feel: "good",
		tags: ["tired"],
	} as const;
	const before = await stateOf(ME, action);
	const applied = await apply(ME, action, null);
	assert.ok(applied.ok && applied.undo);
	assert.equal(applied.body, "Done. Yesterday is saved as Good.");
	const undone = await apply(ME, applied.undo, null);
	assert.equal(undone.body, "Done. That check-in is gone.");
	assert.deepEqual(await stateOf(ME, action), before);
	assert.deepEqual(
		await apply(ME, { ...action, date: addDays(TODAY, 1) }, null),
		{ ok: false, body: ACT_FAILED, undo: null },
	);
});

test("checkin_set keeps the sentence, and won't remove a check-in that has one", {
	skip,
}, async () => {
	const date = addDays(TODAY, -1);
	await db
		.insert(checkins)
		.values({ userId: ME, date, feel: "low", tags: [], note: "long day" });
	const action = {
		type: "checkin_set",
		date,
		feel: "great",
		tags: [],
	} as const;
	const before = await stateOf(ME, action);
	const applied = await apply(ME, action, null);
	assert.ok(applied.ok && applied.undo);
	await apply(ME, applied.undo, null);
	assert.deepEqual(await stateOf(ME, action), before);
	assert.deepEqual(await apply(ME, { ...action, feel: null }, null), {
		ok: false,
		body: "You've added words to that check-in since. Change it on Today.",
		undo: null,
	});
	assert.deepEqual(await stateOf(ME, action), before);
});

test("purchase_add: apply, then its undo, leaves the state as before", {
	skip,
}, async () => {
	const action = {
		type: "purchase_add",
		amount: { amount: "2000", currency: "HUF" },
		merchant: "Kebab",
		category: "fast_food",
		date: TODAY,
	} as const;
	const added = await apply(ME, action, null);
	assert.equal(added.body, "Added. Kebab · 2 000 Ft · today.");
	assert.equal(added.undo?.type, "purchase_remove");
	assert.ok(added.undo);
	const kept = await stateOf(ME, added.undo);
	assert.deepEqual(kept, {
		amount: "2000.00",
		currency: "HUF",
		merchantName: "Kebab",
		category: "fast_food",
		day: TODAY,
	});
	const removed = await apply(ME, added.undo, null);
	assert.equal(removed.body, "Removed Kebab · 2 000 Ft · today.");
	assert.equal(await stateOf(ME, added.undo), null);
	assert.ok(removed.undo);
	assert.ok((await apply(ME, removed.undo, null)).ok);
	assert.deepEqual(await stateOf(ME, added.undo), kept);
	for (const date of [addDays(TODAY, 1), addDays(TODAY, -93)])
		assert.deepEqual(await apply(ME, { ...action, date }, null), {
			ok: false,
			body: ACT_FAILED,
			undo: null,
		});
});

test("a cash purchase named like a person never shows the name", {
	skip,
}, async () => {
	const added = await apply(
		ME,
		{
			type: "purchase_add",
			amount: { amount: "3000", currency: "HUF" },
			merchant: "Kovacs Bence",
			category: "gift",
			date: TODAY,
		},
		null,
	);
	assert.equal(added.body, "Added. a friend · 3 000 Ft · today.");
	assert.ok(added.undo);
	const removed = await apply(ME, added.undo, null);
	assert.equal(removed.body, "Removed a friend · 3 000 Ft · today.");
	assert.equal(
		removed.undo?.type === "purchase_add" && removed.undo.merchant,
		"a friend",
	);
});

test("removing a cash purchase takes its split back, so the money in is not left paid back", {
	skip,
}, async () => {
	const incomeCategory = async () =>
		(
			await db
				.select({ category: moneyIn.category })
				.from(moneyIn)
				.where(eq(moneyIn.id, M1))
		)[0]?.category;
	const added = await apply(
		ME,
		{
			type: "purchase_add",
			amount: { amount: "4670", currency: "HUF" },
			merchant: "Pizza place",
			category: "restaurant",
			date: TODAY,
		},
		null,
	);
	assert.ok(added.undo?.type === "purchase_remove");
	const split = await apply(
		ME,
		{
			type: "split",
			transactionId: added.undo.transactionId,
			moneyInId: M1,
			amount: null,
		},
		null,
	);
	assert.ok(split.ok);
	assert.equal(await incomeCategory(), "paid_back");
	const removed = await apply(ME, added.undo, null);
	assert.equal(
		removed.body,
		"Removed Pizza place · 4 670 Ft · today. Its answers went with it.",
	);
	assert.equal(await incomeCategory(), null);
});

test("purchase_remove of a bank purchase is gone and the row stays", {
	skip,
}, async () => {
	assert.deepEqual(
		await apply(ME, { type: "purchase_remove", transactionId: U1 }, null),
		{ ok: false, body: PURCHASE_GONE, undo: null },
	);
	assert.deepEqual(await categoriesOf([U1]), ["transport"]);
});

test("budget_set: apply, then its undo, leaves the state as before", {
	skip,
}, async () => {
	const action = {
		type: "budget_set",
		amount: 300000,
		currency: "HUF",
	} as const;
	const before = await stateOf(ME, action);
	const applied = await apply(ME, action, null);
	assert.ok(applied.ok && applied.undo);
	assert.equal(applied.body, "Done. Your budget is 300 000 Ft a month.");
	const undone = await apply(ME, applied.undo, null);
	assert.equal(undone.body, "Done. Your budget is back to Moosa's figure.");
	assert.deepEqual(await stateOf(ME, action), before);
});

const limit = (id: string, cap: string): Goal => ({
	id,
	type: "limit",
	originalWords: "less delivery",
	subject: "delivery",
	cap: { amount: cap, currency: "HUF" },
	period: "week",
});

function goalFakes() {
	const G1 = randomUUID();
	const list: Goal[] = [limit(G1, "10000"), limit(randomUUID(), "5000")];
	const at = (id: string) => list.findIndex((g) => g.id === id);
	return {
		G1,
		deps: {
			goals: async () => list.map((g) => ({ ...g })),
			addGoal: async (_u: string, goal: CreateGoal, id?: string) => {
				const made = { ...goal, id: id ?? randomUUID() } as Goal;
				list.push(made);
				return made;
			},
			updateGoal: async (_u: string, id: string, goal: CreateGoal) => {
				const i = at(id);
				if (i < 0) return null;
				list[i] = { ...goal, id } as Goal;
				return list[i];
			},
			removeGoal: async (_u: string, id: string) => {
				const i = at(id);
				if (i < 0) return false;
				list.splice(i, 1);
				return true;
			},
		},
	};
}

test("goal_update: apply, then its undo, leaves the state as before", async () => {
	const { G1, deps } = goalFakes();
	const { id: _id, ...goal } = limit(G1, "8000");
	const action = { type: "goal_update", goalId: G1, goal } as const;
	const before = await stateOf(ME, action, deps);
	const applied = await apply(ME, action, null, deps);
	assert.ok(applied.ok && applied.undo);
	assert.notDeepEqual(await stateOf(ME, action, deps), before);
	const undone = await apply(ME, applied.undo, null, deps);
	assert.ok(undone.ok);
	assert.deepEqual(await stateOf(ME, action, deps), before);
});

test("goal_remove: apply, then its undo, brings the same goal back", async () => {
	const { G1, deps } = goalFakes();
	const action = { type: "goal_remove", goalId: G1 } as const;
	const before = await stateOf(ME, action, deps);
	const applied = await apply(ME, action, null, deps);
	assert.ok(applied.ok && applied.undo);
	assert.equal(await stateOf(ME, action, deps), null);
	const undone = await apply(ME, applied.undo, null, deps);
	assert.ok(undone.ok && undone.undo);
	assert.deepEqual(undone.undo, { type: "goal_remove", goalId: G1 });
	assert.deepEqual(await stateOf(ME, action, deps), before);
});

test("purchase_context: apply, then its undo, leaves the state as before", async () => {
	const T = randomUUID();
	const store = new Map<
		string,
		{ kind: PurchaseContextKind | null; note: string | null }
	>();
	const done = { ok: true as const, context: null, date: TODAY };
	const deps = {
		context: async (_u: string, id: string) => store.get(id) ?? null,
		saveContext: async (
			_u: string,
			id: string,
			body: { kind?: PurchaseContextKind; note?: string | null },
		) => {
			store.set(id, { kind: body.kind ?? null, note: body.note ?? null });
			return done;
		},
		deleteContext: async (_u: string, id: string) => {
			store.delete(id);
			return done;
		},
		restoreContext: async (_u: string, id: string, note: string) => {
			store.set(id, { kind: null, note });
			return done;
		},
	};
	const action = {
		type: "purchase_context",
		transactionId: T,
		kind: "planned",
		note: "for the trip",
	} as const;
	const before = await stateOf(ME, action, deps);
	const applied = await apply(
		ME,
		action,
		{ title: "Wolt · 4 890 Ft · today", detail: "Planned it" },
		deps,
	);
	assert.equal(applied.body, "Saved. Wolt · 4 890 Ft · today: Planned it.");
	assert.deepEqual(applied.undo, {
		type: "purchase_context",
		transactionId: T,
		kind: null,
		note: null,
	});
	assert.ok(applied.undo);
	const undone = await apply(ME, applied.undo, null, deps);
	assert.equal(undone.body, "Done. That answer is gone.");
	assert.deepEqual(await stateOf(ME, action, deps), before);
	store.set(T, { kind: null, note: "only words" });
	const wordsOnly = await stateOf(ME, action, deps);
	const again = await apply(
		ME,
		action,
		{ title: "Wolt · 4 890 Ft · today", detail: "Planned it" },
		deps,
	);
	assert.deepEqual(again.undo, {
		type: "purchase_context",
		transactionId: T,
		kind: null,
		note: "only words",
	});
	assert.ok(again.undo);
	assert.ok((await apply(ME, again.undo, null, deps)).ok);
	assert.deepEqual(await stateOf(ME, action, deps), wordsOnly);
});

test("undoing a kind keeps the words the purchase had before", {
	skip,
}, async () => {
	await db.insert(purchaseContext).values({
		transactionId: A1,
		userId: ME,
		kind: null,
		note: "only words",
		source: "card",
		decidedBy: "user",
	});
	const action = {
		type: "purchase_context",
		transactionId: A1,
		kind: "planned",
		note: "planned it",
	} as const;
	const before = await stateOf(ME, action);
	const applied = await apply(ME, action, {
		title: "A purchase · 5 000 Ft · today",
		detail: "Planned it",
	});
	assert.ok(applied.ok && applied.undo);
	assert.deepEqual(await stateOf(ME, action), {
		kind: "planned",
		note: "planned it",
	});
	assert.ok((await apply(ME, applied.undo, null)).ok);
	assert.deepEqual(await stateOf(ME, action), before);
});

test("pattern_answer: fine over a stored yes undoes back to yes; yes has no undo", async () => {
	const P = randomUUID();
	const rows: { id: string; verdict: PatternVerdict }[] = [
		{ id: P, verdict: "yes" },
	];
	const set = (v: PatternVerdict) => {
		rows[0] = { id: P, verdict: v };
		return rows[0];
	};
	const deps = {
		patterns: async () => rows.map((r) => ({ ...r })),
		verdict: async (_u: string, _id: string, v: "yes" | "tweak" | "fine") => {
			set(v);
			return { draft: null, what: "fast food on long Tuesdays" };
		},
		setVerdict: async (_u: string, _id: string, v: PatternVerdict) => set(v),
		clearVerdict: async () => Boolean(set("none")),
	};
	const action = {
		type: "pattern_answer",
		patternId: P,
		verdict: "fine",
	} as const;
	const before = await stateOf(ME, action, deps);
	const applied = await apply(ME, action, null, deps);
	assert.deepEqual(applied.undo, {
		type: "pattern_answer",
		patternId: P,
		verdict: "yes",
		restore: true,
	});
	assert.ok(applied.undo);
	const undone = await apply(ME, applied.undo, null, deps);
	assert.equal(undone.body, "Done. I've taken that answer back.");
	assert.deepEqual(await stateOf(ME, action, deps), before);
	assert.equal(rows[0]?.verdict, "yes");
	assert.equal(
		(await apply(ME, { ...action, verdict: "yes" }, null, deps)).undo,
		null,
	);
});

test("a stamp ignores key order and tells states apart", () => {
	assert.equal(
		stampOf({ a: 1, b: { c: 2, d: 3 } }),
		stampOf({ b: { d: 3, c: 2 }, a: 1 }),
	);
	assert.match(stampOf(null), /^[0-9a-f]{32}$/);
	assert.equal(stampOf(undefined), stampOf(null));
	assert.notEqual(stampOf({ a: 1 }), stampOf({ a: 2 }));
});

test("no result names the person or carries their key", () => {
	assert.ok(seen.length > 0);
	const text = JSON.stringify(seen).toLowerCase();
	for (const bad of ["kovacs", keyOfA, keyOfM])
		assert.equal(text.includes(bad), false, bad);
});
