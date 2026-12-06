import assert from "node:assert/strict";
import { test } from "node:test";
import type { MoosaCard } from "@moosa/shared";
import {
	type Acted,
	WHICH_MONEY_IN,
	WHICH_PURCHASE,
	whichPurchase,
} from "../../src/lib/moosa/act";
import { stampOf } from "../../src/lib/moosa/actions";
import {
	type AskPack,
	type AskRefs,
	NO_REFS,
	recentHistory,
} from "../../src/lib/moosa/ask";
import {
	CHANGE_WHAT,
	type ChangeDeps,
	type ChangeReply,
	candidatesFor,
	cardsForChanges,
	MONEY_IN_NONE,
	NOTHING_TO_UNDO,
} from "../../src/lib/moosa/change";
import { type PurchaseRow, recentFor } from "../../src/lib/moosa/purchases";

const at = new Date("2026-12-06T12:00:00.000Z");
const uuid = (n: number) =>
	`00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const ID = {
	p1: uuid(1),
	p2: uuid(2),
	p3: uuid(3),
	p4: uuid(4),
	bence: uuid(5),
	b1: uuid(6),
	b2: uuid(7),
	b3: uuid(8),
	friend: uuid(9),
	in1: uuid(10),
	in2: uuid(11),
	group: uuid(12),
};

const row = (
	id: string,
	merchant: string,
	amount: string,
	category: string | null,
	time: string,
) =>
	({
		id,
		merchantName: merchant,
		merchantRaw: merchant,
		amount,
		currency: "HUF",
		category,
		occurredAt: new Date(time),
		fixedCost: false,
		dateOnly: false,
		source: "bank",
	}) as PurchaseRow;

const RECENT = [
	row(ID.p1, "Mammut", "8990.00", "shopping", "2026-12-04T14:00:00Z"),
	row(ID.p2, "Uber", "4671.00", "transport", "2026-12-04T13:00:00Z"),
	row(ID.p3, "Lidl", "3200.00", "groceries", "2026-12-04T12:00:00Z"),
	row(ID.p4, "Lidl", "1150.00", "groceries", "2026-12-04T11:00:00Z"),
];
const OLDER = [
	row(ID.bence, "a friend", "12000.00", null, "2026-11-28T10:00:00Z"),
	row(ID.b1, "Biotech Usa", "15990.00", "shopping", "2026-11-20T10:00:00Z"),
	row(ID.b2, "Biotech Usa", "9990.00", "shopping", "2026-11-10T10:00:00Z"),
	row(ID.b3, "Biotech Usa", "7490.00", "fitness", "2026-10-30T10:00:00Z"),
];
const REAL = new Map([
	[ID.bence, "Kovacs Bence"],
	[ID.b1, "Biotech Usa"],
	[ID.b2, "Biotech Usa"],
	[ID.b3, "Biotech Usa"],
]);

function setup(rows: PurchaseRow[] = RECENT, more: Partial<AskPack> = {}) {
	const { recent, purchases } = recentFor(rows, new Map(), "2026-12-06");
	const pack = {
		now: { spentToday: { amount: "0.00", currency: "HUF" } },
		today: { date: "2026-12-06", weekday: "Sunday" },
		recent,
		goals: [],
		patterns: [],
		told: [],
		...more,
	} as unknown as AskPack;
	const refs: AskRefs = { ...NO_REFS, purchases };
	return { pack, refs };
}

const EMPTY: ChangeReply["changes"][number] = {
	what: "payment",
	ref: null,
	category: null,
	group: null,
	mine: null,
	amount: null,
	date: null,
	merchant: null,
	feel: null,
	tags: null,
};

const fakes = (): Partial<ChangeDeps> => ({
	purchases: async () => [...RECENT, ...OLDER],
	realNames: async () => REAL,
	moneyIn: async () => [],
	keyCount: async (_u, id, category) => {
		const shop = OLDER.find((r) => r.id === id)?.merchantName;
		return OLDER.filter(
			(r) => r.merchantName === shop && r.category !== category,
		).length;
	},
	offers: async () => [],
	groups: async () => [
		{
			id: ID.group,
			name: "Ski trip",
			count: 2,
			totals: [],
			from: null,
			to: null,
		},
	],
	thread: async () => [],
	state: async () => null,
	shopLike: async () => true,
});

type Seen = Record<string, unknown> & {
	purchases: {
		ref: string;
		merchant: string | null;
		named?: true;
		viewing?: true;
	}[];
	groups: unknown[];
};
let seen: Seen = { purchases: [], groups: [] };

async function run(
	question: string,
	changes: ChangeReply["changes"],
	over: Partial<ChangeDeps> = {},
	given = setup(),
): Promise<Acted> {
	const deps = { ...fakes(), ...over };
	const found = await candidatesFor(
		"u1",
		question,
		given.pack,
		given.refs,
		at,
		deps,
	);
	seen = {
		purchases: found.purchases,
		groups: found.groups.map(({ ref, name }) => ({ ref, name })),
	};
	return cardsForChanges(
		{
			userId: "u1",
			question,
			history: [],
			pack: given.pack,
			refs: given.refs,
			at,
		},
		changes,
		deps,
	);
}

const cardsOf = (acted: Acted): MoosaCard[] => {
	assert.ok("cards" in acted, JSON.stringify(acted));
	return acted.cards;
};
const cardOf = (acted: Acted) => {
	const [c] = cardsOf(acted);
	assert.ok(c);
	return {
		title: c.title,
		detail: c.detail,
		confirm: c.confirm,
		action: c.action,
	};
};
const lineOf = (acted: Acted) => {
	assert.ok("line" in acted, JSON.stringify(acted));
	return acted;
};

test("a re-categorisation becomes one card built from the database", async () => {
	const acted = await run("The Mammut purchase was protein for the gym", [
		{ ...EMPTY, what: "payment", ref: "p1", category: "fitness" },
	]);
	assert.deepEqual(cardOf(acted), {
		title: "Mammut · 8 990 Ft · Friday",
		detail: "Shopping → Fitness",
		confirm: "Change it",
		action: {
			type: "payment_set",
			side: "out",
			id: ID.p1,
			category: "fitness",
			note: "The Mammut purchase was protein for the gym",
		},
	});
});

test("a friend named by the user is matched on the server and never sent", async () => {
	const acted = await run(
		"The 12 000 I sent Bence was my half of the ski trip",
		[{ ...EMPTY, what: "payment", ref: "c1", group: "Ski trip" }],
	);
	assert.equal(cardOf(acted).detail, "Filed under Ski trip");
	assert.equal(cardOf(acted).confirm, "Save it");
	assert.equal(
		JSON.stringify([seen.purchases, seen.groups])
			.toLowerCase()
			.includes("bence"),
		false,
	);
	assert.equal(seen.purchases.find((p) => p.ref === "c1")?.named, true);
	assert.equal(cardOf(acted).title.toLowerCase().includes("bence"), false);
});

test("a manual purchase named like a person is a friend to the model and on the card", async () => {
	const manual = {
		...row(
			ID.bence,
			"Kovacs Bence",
			"12000.00",
			"restaurant",
			"2026-11-28T10:00:00Z",
		),
		source: "manual",
	} as PurchaseRow;
	const acted = await run(
		"The 12 000 dinner with Bence was a gift",
		[{ ...EMPTY, what: "payment", ref: "c1", category: "gift" }],
		{ purchases: async () => [...RECENT, manual] },
	);
	assert.equal(cardOf(acted).title, "a friend · 12 000 Ft · Sat 28 Nov");
	assert.equal(JSON.stringify(seen).toLowerCase().includes("kovacs"), false);
});

test("an invented ref, category or group gives a question, not a card", async () => {
	const { pack } = setup();
	assert.deepEqual(
		lineOf(
			await run("The Mammut purchase was for my trip", [
				{ ...EMPTY, what: "payment", ref: "p9", category: "fitness" },
			]),
		),
		{ line: whichPurchase(pack.recent), reason: "clarify" },
	);
	assert.deepEqual(
		lineOf(
			await run("The Mammut purchase was protein", [
				{ ...EMPTY, what: "payment", ref: "p1", category: "protein" },
			]),
		),
		{ line: CHANGE_WHAT, reason: "clarify" },
	);
	assert.deepEqual(
		lineOf(
			await run("The Mammut purchase was for my trip", [
				{ ...EMPTY, what: "payment", ref: "p1", group: "Alps 2027" },
			]),
		),
		{ line: CHANGE_WHAT, reason: "clarify" },
	);
});

test("a ref the words do not point at gets the purchase question", async () => {
	const acted = await run("that one was a gift", [
		{ ...EMPTY, what: "payment", ref: "p2", category: "gift" },
	]);
	assert.ok(lineOf(acted).line.startsWith(WHICH_PURCHASE));
});

test("the purchase open on screen passes without being named", async () => {
	const viewed = setup(RECENT, {
		viewing: { screen: "purchase", label: "Uber", purchase: "p2" },
	});
	const acted = await run(
		"this was a gift",
		[{ ...EMPTY, what: "payment", ref: "p2", category: "gift" }],
		{},
		viewed,
	);
	assert.equal(cardOf(acted).title, "Uber · 4 671 Ft · Friday");
	assert.equal(seen.purchases.find((p) => p.ref === "p2")?.viewing, true);
	assert.equal(seen.purchases.find((p) => p.ref === "p1")?.viewing, undefined);
});

test("two purchases at one shop on one day: Moosa asks which", async () => {
	const acted = await run("the Lidl one was a gift", [
		{ ...EMPTY, what: "payment", ref: "p3", category: "gift" },
	]);
	assert.ok(lineOf(acted).line.startsWith(WHICH_PURCHASE));
	const byAmount = await run("the 3 200 at Lidl was a gift", [
		{ ...EMPTY, what: "payment", ref: "p3", category: "gift" },
	]);
	assert.equal(cardOf(byAmount).detail, "Groceries → Gift");
});

test("a change that is already saved says so", async () => {
	const acted = await run("The Mammut purchase was shopping", [
		{ ...EMPTY, what: "payment", ref: "p1", category: "shopping" },
	]);
	assert.deepEqual(lineOf(acted), {
		line: "That one is already saved like that.",
		reason: "answered",
	});
});

test("saving or investing is marked, not re-labelled", async () => {
	const acted = await run("The Mammut purchase went to my savings", [
		{ ...EMPTY, what: "payment", ref: "p1", category: "saved" },
	]);
	assert.equal(
		cardOf(acted).detail,
		"Saved / invested: left out of spending and your score",
	);
	assert.equal(cardOf(acted).confirm, "Mark it");
});

test("everything at a shop becomes a rule card with the count", async () => {
	const acted = await run("everything at Biotech USA is fitness", [
		{ ...EMPTY, what: "everything_at", ref: "c1", category: "fitness" },
	]);
	assert.deepEqual(cardOf(acted), {
		title: "Everything at Biotech USA",
		detail: "2 past purchases become Fitness, and new ones too.",
		confirm: "Apply",
		action: {
			type: "rule_set",
			like: { side: "out", id: ID.b1 },
			category: "fitness",
			note: null,
		},
	});
	const person = await run(
		"everything at Biotech USA is fitness",
		[{ ...EMPTY, what: "everything_at", ref: "c1", category: "fitness" }],
		{ shopLike: async () => false },
	);
	assert.equal(cardOf(person).title, "Every payment to this person");
});

test("money in is found by amount in code; two matches ask", async () => {
	const salary = {
		id: ID.in1,
		amount: "50000.00",
		currency: "HUF",
		occurredAt: new Date("2026-12-01T09:00:00Z"),
		payerName: "Szabo Peter",
	};
	const one = await run(
		"That 50 000 was my salary",
		[{ ...EMPTY, what: "money_in", category: "salary" }],
		{ moneyIn: async () => [salary] },
	);
	assert.deepEqual(cardOf(one), {
		title: "Money in",
		detail: "50 000 Ft on Tuesday: Salary or wages",
		confirm: "Save it",
		action: { type: "payment_set", side: "in", id: ID.in1, category: "salary" },
	});
	assert.equal("moneyIn" in seen, false);
	assert.equal(JSON.stringify(seen).includes("Szabo"), false);
	const older = {
		...salary,
		id: ID.in2,
		occurredAt: new Date("2026-11-03T09:00:00Z"),
	};
	const two = await run(
		"That 50 000 was my salary",
		[{ ...EMPTY, what: "money_in", category: "salary" }],
		{ moneyIn: async () => [older, salary] },
	);
	assert.deepEqual(lineOf(two), {
		line: `${WHICH_MONEY_IN} 50 000 Ft on 1 Dec or 50 000 Ft on 3 Nov?`,
		reason: "clarify",
		picker: true,
	});
	const dated = await run(
		"That 50 000 was my salary the one on 3 Nov",
		[{ ...EMPTY, what: "money_in", category: "salary", date: "2026-11-03" }],
		{ moneyIn: async () => [older, salary] },
	);
	const picked = cardOf(dated).action;
	assert.ok(picked.type === "payment_set" && picked.id === ID.in2);
	const none = await run(
		"That 70 000 was my salary",
		[{ ...EMPTY, what: "money_in", category: "salary" }],
		{ moneyIn: async () => [salary] },
	);
	assert.deepEqual(lineOf(none), { line: MONEY_IN_NONE, reason: "clarify" });
});

test("a masked row's stand-in name never counts as named", async () => {
	const masked = row(
		ID.friend,
		"a friend",
		"5000.00",
		"restaurant",
		"2026-12-03T10:00:00Z",
	);
	const given = setup([...RECENT, masked]);
	await run(
		"a friend paid",
		[],
		{
			purchases: async () => [...RECENT, masked],
			realNames: async () => new Map([[ID.friend, "Kiss Anna"]]),
		},
		given,
	);
	const candidate = seen.purchases.find((p) => p.merchant === "a friend");
	assert.ok(candidate);
	assert.equal(candidate.named, undefined);
});

test("undo that becomes a card that points at the result", async () => {
	const state = {
		category: "fitness",
		note: "secret words note",
		group: "Secret trip",
		noSplit: false,
	};
	const undo = {
		type: "payment_set" as const,
		side: "out" as const,
		id: ID.p1,
		category: null,
		note: "secret words note",
		group: "Secret trip",
	};
	const older = {
		type: "purchase_add" as const,
		amount: { amount: "900.00", currency: "HUF" },
		merchant: "Langos Bufe",
		category: null,
		date: "2026-12-05",
	};
	const thread = [
		{
			seq: 9,
			senderId: "moosa",
			time: "2026-12-06T11:57:00.000Z",
			content: JSON.stringify({
				type: "result",
				seq: 8,
				ok: true,
				body: "Removed it.",
				action: "purchase_remove",
				undo: older,
				stamp: stampOf(null),
			}),
		},
		{
			seq: 12,
			senderId: "u1",
			time: "2026-12-06T11:58:00.000Z",
			content: '{"type":"confirm","seq":11}',
		},
		{
			seq: 13,
			senderId: "moosa",
			time: "2026-12-06T11:58:01.000Z",
			content: JSON.stringify({
				type: "result",
				seq: 12,
				ok: true,
				body: "Done. Mammut · 8 990 Ft · Friday: Fitness.",
				action: "payment_set",
				undo,
				stamp: stampOf(state),
			}),
		},
	];
	const acted = await run("undo that", [{ ...EMPTY, what: "undo" }], {
		thread: async () => thread,
		state: async () => state,
	});
	const [card] = cardsOf(acted);
	assert.equal(card?.undoes, 13);
	assert.equal(card?.title, "Done. Mammut · 8 990 Ft · Friday: Fitness.");
	assert.deepEqual(card?.action, undo);
	const told = JSON.stringify([seen, recentHistory(thread, "u1", at)]);
	for (const secret of ["secret words note", "Secret trip", "Langos Bufe"])
		assert.equal(told.includes(secret), false, secret);
	const changed = await run("undo that", [{ ...EMPTY, what: "undo" }], {
		thread: async () => thread.slice(1),
		state: async () => ({ ...state, category: "shopping" }),
	});
	assert.deepEqual(lineOf(changed), {
		line: NOTHING_TO_UNDO,
		reason: "answered",
	});
});

test("a cash purchase needs its amount and name in the user's words", async () => {
	const acted = await run("2000 on a kebab in cash", [
		{ ...EMPTY, what: "add", amount: "2000", merchant: "kebab" },
	]);
	assert.deepEqual(cardOf(acted), {
		title: "kebab · 2 000 Ft · today",
		detail: "A cash purchase",
		confirm: "Add it",
		action: {
			type: "purchase_add",
			amount: { amount: "2000.00", currency: "HUF" },
			merchant: "kebab",
			category: null,
			date: "2026-12-06",
		},
	});
	const invented = await run("2000 on a kebab in cash", [
		{ ...EMPTY, what: "add", amount: "9999", merchant: "kebab" },
	]);
	assert.deepEqual(lineOf(invented), { line: CHANGE_WHAT, reason: "clarify" });
});

test("a cash purchase keeps a capitalised name the user typed in lower case", async () => {
	const titleOf = async (question: string, merchant: string) =>
		cardOf(
			await run(question, [
				{ ...EMPTY, what: "add", amount: "3500", merchant },
			]),
		).title;
	assert.equal(
		await titleOf("add a 3 500 Ft cash lunch today", "Cash Lunch"),
		"Cash Lunch · 3 500 Ft · today",
	);
	assert.equal(
		await titleOf("I bought a 3 500 Ft birthday gift today", "Birthday Gift"),
		"Birthday Gift · 3 500 Ft · today",
	);
	assert.equal(
		await titleOf("I gave Horváth Dóra 3 500 Ft in cash", "Horváth Dóra"),
		"a friend · 3 500 Ft · today",
	);
});

test("a cash purchase gets a category only when the user said one", async () => {
	const add = (category: string) => [
		{
			...EMPTY,
			what: "add" as const,
			amount: "1900",
			merchant: "popcorn",
			category,
		},
	];
	const guessed = cardOf(
		await run("I paid 1 900 Ft in cash for popcorn", add("fast_food")),
	);
	assert.equal(guessed.detail, "A cash purchase");
	assert.equal(
		guessed.action.type === "purchase_add" && guessed.action.category,
		null,
	);
	const said = cardOf(
		await run("1 900 Ft cash for popcorn, it was fast food", add("fast_food")),
	);
	assert.equal(said.detail, "A cash purchase, Fast food");
	assert.equal(
		said.action.type === "purchase_add" && said.action.category,
		"fast_food",
	);
});

test("split: the bank repayment is linked when there is one, else the stated part", async () => {
	const offer = {
		moneyInId: ID.in1,
		transactionId: ID.p2,
		part: "half" as const,
		learned: false,
		yours: "2336.00",
		currency: "HUF",
	};
	const back = {
		id: ID.in1,
		amount: "2335.00",
		currency: "HUF",
		occurredAt: new Date("2026-12-05T09:00:00Z"),
		payerName: "Kiss Anna",
	};
	const linked = await run(
		"Uber on Friday was shared, Anna paid me back half",
		[{ ...EMPTY, what: "split", ref: "p2", mine: "half" }],
		{ offers: async () => [offer], moneyIn: async () => [back] },
	);
	assert.deepEqual(cardOf(linked), {
		title: "Uber · 4 671 Ft · Friday",
		detail:
			"Counts as 2 336 Ft. 2 335 Ft from a friend yesterday is paid back, not income.",
		confirm: "Count my half",
		action: {
			type: "split",
			transactionId: ID.p2,
			moneyInId: ID.in1,
			amount: null,
		},
	});
	const stated = await run(
		"Uber on Friday was shared, Anna paid me back half",
		[{ ...EMPTY, what: "split", ref: "p2", mine: "half" }],
	);
	assert.deepEqual(cardOf(stated), {
		title: "Uber · 4 671 Ft · Friday",
		detail: "Counts as 2 336 Ft. The rest was someone else's part.",
		confirm: "Count my half",
		action: {
			type: "split",
			transactionId: ID.p2,
			moneyInId: null,
			amount: "2335.50",
		},
	});
	const neither = await run("Uber on Friday was shared", [
		{ ...EMPTY, what: "split", ref: "p2" },
	]);
	assert.deepEqual(lineOf(neither), { line: CHANGE_WHAT, reason: "clarify" });
});

test("a check-in, a budget and a group rename are checked against the words", async () => {
	const checkin = await run("yesterday was a rough, tired day", [
		{ ...EMPTY, what: "checkin", feel: "rough", tags: ["tired", "tired"] },
	]);
	assert.deepEqual(cardOf(checkin), {
		title: "Check-in · yesterday",
		detail: "Rough · Tired",
		confirm: "Save it",
		action: {
			type: "checkin_set",
			date: "2026-12-05",
			feel: "rough",
			tags: ["tired"],
		},
	});
	const budget = await run("set my budget to 150 000", [
		{ ...EMPTY, what: "budget", amount: "150000" },
	]);
	assert.deepEqual(cardOf(budget).action, {
		type: "budget_set",
		amount: 150000,
		currency: "HUF",
	});
	const rename = await run("call the ski trip Alps 2027", [
		{ ...EMPTY, what: "group_rename", ref: "t1", group: "Alps 2027" },
	]);
	assert.deepEqual(cardOf(rename), {
		title: "Ski trip",
		detail: "Renamed to Alps 2027",
		confirm: "Rename it",
		action: { type: "group_set", groupId: ID.group, name: "Alps 2027" },
	});
});

test("no change gives the set line", async () => {
	assert.deepEqual(lineOf(await run("that was a gift", [])), {
		line: CHANGE_WHAT,
		reason: "clarify",
	});
});
