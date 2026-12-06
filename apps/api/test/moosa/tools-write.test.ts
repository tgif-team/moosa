import assert from "node:assert/strict";
import { test } from "node:test";
import { type Goal, moosaProposalSchema } from "@moosa/shared";
import { z } from "zod";
import {
	ASK_GOALS_FULL,
	ASK_WHICH_GOAL,
	WHICH_MONEY_IN,
	whichPurchase,
} from "../../src/lib/moosa/act";
import { type AskPack, type AskRefs, NO_REFS } from "../../src/lib/moosa/ask";
import {
	type ChangeDeps,
	MONEY_IN_NONE,
	REMOVE_CASH_ONLY,
} from "../../src/lib/moosa/change";
import { type PurchaseRow, recentFor } from "../../src/lib/moosa/purchases";
import type { ToolCtx, WriteResult } from "../../src/lib/moosa/tools/types";
import { writeTools } from "../../src/lib/moosa/tools/write";

const at = new Date("2026-12-06T12:00:00.000Z");
const uuid = (n: number) =>
	`00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const ID = {
	bar: uuid(1),
	uber: uuid(2),
	friend: uuid(3),
	rent: uuid(4),
	in1: uuid(5),
	in2: uuid(6),
	g1: uuid(7),
	g2: uuid(8),
	g3: uuid(9),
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
	row(ID.bar, "Cooltour Bar", "4500.00", "restaurant", "2026-12-05T21:00:00Z"),
	row(ID.uber, "Uber", "4671.00", "transport", "2026-12-04T13:00:00Z"),
	row(ID.friend, "a friend", "6000.00", null, "2026-12-03T10:00:00Z"),
];
const RENT = row(
	ID.rent,
	"a friend",
	"140000.00",
	"transfer",
	"2026-11-01T10:00:00Z",
);

const goal = (id: string, words: string): Goal => ({
	id,
	type: "save_toward",
	originalWords: words,
	target: { amount: "100000.00", currency: "HUF" },
	by: "2027-06-01",
});

function ctxFor(
	question: string,
	more: { pack?: Partial<AskPack>; refs?: Partial<AskRefs> } = {},
): ToolCtx {
	const { recent, purchases } = recentFor(RECENT, new Map(), "2026-12-06");
	return {
		userId: "u1",
		at,
		today: "2026-12-06",
		lang: "en",
		calendar: true,
		question,
		history: [],
		pack: {
			now: { spentToday: { amount: "0.00", currency: "HUF" } },
			today: { date: "2026-12-06", weekday: "Sunday" },
			recent,
			goals: [],
			patterns: [],
			...more.pack,
		} as unknown as AskPack,
		refs: { ...NO_REFS, purchases, ...more.refs },
	};
}

const salary = {
	id: ID.in1,
	amount: "50000.00",
	currency: "HUF",
	occurredAt: new Date("2026-12-01T09:00:00Z"),
	payerName: "Szabo Peter",
};

const fakes = (over: Partial<ChangeDeps> = {}): Partial<ChangeDeps> => ({
	purchases: async () => RECENT,
	purchasesByIds: async (_u, ids) => [RENT].filter((r) => ids.includes(r.id)),
	realNames: async () => new Map([[ID.friend, "Kovacs Bence"]]),
	moneyIn: async () => [salary],
	keyCount: async () => 3,
	offers: async () => [],
	groups: async () => [],
	thread: async () => [],
	state: async () => null,
	shopLike: async (_u, id) => id !== ID.friend,
	...over,
});

async function call(
	name: string,
	args: unknown,
	ctx: ToolCtx,
	over: Partial<ChangeDeps> = {},
): Promise<WriteResult> {
	const tool = writeTools(fakes(over)).find((t) => t.name === name);
	assert.ok(tool, name);
	const parsed = tool.args.safeParse(args);
	assert.ok(parsed.success, JSON.stringify(parsed.error?.issues));
	return tool.card(parsed.data, ctx);
}

const cardOf = (r: WriteResult) => {
	assert.ok("card" in r, JSON.stringify(r));
	assert.ok(
		moosaProposalSchema.safeParse({ type: "proposal", asked: 1, ...r.card })
			.success,
		JSON.stringify(r.card),
	);
	return r.card;
};

test("every tool is a write tool with a schema the model can read", () => {
	const tools = writeTools();
	assert.deepEqual(
		tools.map((t) => t.name),
		[
			"categorise",
			"categorise_shop",
			"label_person",
			"file_under_trip",
			"purchase_context",
			"goal_add",
			"goal_update",
			"teach_answer",
			"open_deck",
			"goal_remove",
			"purchase_add",
			"purchase_remove",
			"split",
			"money_in_set",
			"trip_rename",
			"checkin",
			"budget",
			"pattern_answer",
			"undo_last",
		],
	);
	for (const t of tools) {
		assert.equal(t.kind, "write");
		assert.ok(t.description.length > 20, t.name);
		assert.equal(z.toJSONSchema(t.args).type, "object", t.name);
	}
});

test("categorise_shop makes a rule card", async () => {
	const ctx = ctxFor(
		"cooltour bar is going out, categorise everything from there as one",
	);
	const card = cardOf(
		await call("categorise_shop", { purchase: "p1", category: "bars" }, ctx),
	);
	assert.deepEqual(card.action, {
		type: "rule_set",
		like: { side: "out", id: ID.bar },
		category: "bars",
		note: null,
	});
	assert.equal(card.title, "Everything at Cooltour Bar");
	const invented = writeTools()
		.find((t) => t.name === "categorise_shop")
		?.args.safeParse({ purchase: "p1", category: "going_out" });
	assert.equal(invented?.success, false);
});

test("categorise_shop refuses a purchase the user named only by its category word", async () => {
	const ctx = ctxFor("put everything from Transport Cafe under bars");
	const args = { purchase: "p2", category: "bars" };
	assert.ok("card" in (await call("categorise", args, ctx)));
	assert.ok("ask" in (await call("categorise_shop", args, ctx)));
});

test("a shop's name finds the payment when the ref is missing or a guess", async () => {
	const ctx = ctxFor("put everything from Uber under transport");
	for (const args of [
		{ shop: "Uber", category: "transport" },
		{ purchase: "p19", shop: "uber", category: "transport" },
		{ purchase: "p1", shop: "Uber", category: "transport" },
	]) {
		const card = cardOf(await call("categorise_shop", args, ctx));
		assert.equal(card.title, "Everything at Uber");
		assert.deepEqual(card.action, {
			type: "rule_set",
			like: { side: "out", id: ID.uber },
			category: "transport",
			note: null,
		});
	}
	const one = cardOf(
		await call(
			"categorise",
			{ shop: "Uber", category: "restaurant" },
			ctxFor("my last Uber was a restaurant"),
		),
	);
	assert.equal(one.action.type === "payment_set" && one.action.id, ID.uber);
	assert.ok(
		"ask" in
			(await call("categorise_shop", { shop: "Lidl", category: "bars" }, ctx)),
	);
});

test("a demo shop with a two-word name keeps its name on the shop-wide card", async () => {
	const embassy = {
		...row(
			uuid(20),
			"Espresso Embassy",
			"1020.00",
			"coffee",
			"2026-11-20T10:00:00Z",
		),
		source: "seed",
	} as PurchaseRow;
	const card = cardOf(
		await call(
			"categorise_shop",
			{ shop: "Espresso Embassy", category: "restaurant" },
			ctxFor("put everything from Espresso Embassy under restaurants"),
			{ purchases: async () => [...RECENT, embassy] },
		),
	);
	assert.equal(card.title, "Everything at Espresso Embassy");
	assert.equal(
		card.action.type === "rule_set" && card.action.like.id,
		uuid(20),
	);
});

test("purchase_remove makes a card for a cash purchase and says no for a bank one", async () => {
	const ctx = ctxFor("remove my last Uber purchase");
	const uber = RECENT.filter((r) => r.id === ID.uber);
	assert.deepEqual(
		await call("purchase_remove", { shop: "Uber" }, ctx, {
			purchasesByIds: async () => uber,
		}),
		{ ask: REMOVE_CASH_ONLY },
	);
	const card = cardOf(
		await call("purchase_remove", { purchase: "p2" }, ctx, {
			purchasesByIds: async () =>
				uber.map((r) => ({ ...r, source: "manual" }) as PurchaseRow),
		}),
	);
	assert.deepEqual(card.action, {
		type: "purchase_remove",
		transactionId: ID.uber,
	});
	assert.equal(card.confirm, "Remove it");
	assert.ok("ask" in (await call("purchase_remove", { shop: "KFC" }, ctx)));
});

test("amount not in words is refused", async () => {
	const args = {
		amount: 3500,
		merchant: "lunch",
		date: "2026-12-05",
	};
	const refused = await call(
		"purchase_add",
		args,
		ctxFor("add a cash lunch yesterday"),
	);
	assert.ok("ask" in refused);
	const card = cardOf(
		await call(
			"purchase_add",
			args,
			ctxFor("add a 3,5 ezer cash lunch yesterday"),
		),
	);
	assert.deepEqual(card.action, {
		type: "purchase_add",
		amount: { amount: "3500.00", currency: "HUF" },
		merchant: "lunch",
		category: null,
		date: "2026-12-05",
	});
});

test("goal_update targets the named goal", async () => {
	const goals = new Map([
		["g1", goal(ID.g1, "Save for a bike")],
		["g2", goal(ID.g2, "Save for Japan")],
	]);
	const ctx = ctxFor("make the Japan goal 200 000 by June", {
		refs: { goals },
	});
	const draft = {
		type: "save_toward",
		originalWords: "make the Japan goal 200 000 by June",
		target: { amount: "200000.00", currency: "HUF" },
		by: "2027-06-01",
	};
	const card = cardOf(await call("goal_update", { goal: "g2", draft }, ctx));
	assert.equal(card.action.type, "goal_update");
	assert.ok(card.action.type === "goal_update");
	assert.equal(card.action.goalId, ID.g2);
	assert.equal(card.action.goal.originalWords, "Save for Japan");
	assert.match(card.detail ?? "", /^replaces: /);
	assert.deepEqual(await call("goal_update", { goal: "g9", draft }, ctx), {
		ask: ASK_WHICH_GOAL,
	});
	const added = cardOf(await call("goal_add", { draft }, ctx));
	assert.equal(added.action.type, "goal_add");
	goals.set("g3", goal(ID.g3, "Save for a laptop"));
	assert.deepEqual(await call("goal_add", { draft }, ctx), {
		ask: ASK_GOALS_FULL,
	});
});

test("money in several matches is a picker", async () => {
	const older = {
		...salary,
		id: ID.in2,
		occurredAt: new Date("2026-11-03T09:00:00Z"),
	};
	const r = await call(
		"money_in_set",
		{ category: "salary" },
		ctxFor("That 50 000 was my salary"),
		{ moneyIn: async () => [older, salary] },
	);
	assert.deepEqual(r, {
		picker: `${WHICH_MONEY_IN} 50 000 Ft on 1 Dec or 50 000 Ft on 3 Nov?`,
	});
	const one = cardOf(
		await call(
			"money_in_set",
			{ category: "salary" },
			ctxFor("That 50 000 was my salary"),
		),
	);
	assert.deepEqual(one.action, {
		type: "payment_set",
		side: "in",
		id: ID.in1,
		category: "salary",
	});
});

test("money in no match is an ask", async () => {
	assert.deepEqual(
		await call(
			"money_in_set",
			{ category: "salary" },
			ctxFor("That 70 000 was my salary"),
		),
		{ ask: MONEY_IN_NONE },
	);
});

test("read tool ref is a candidate when named", async () => {
	const refs = {
		purchases: new Map([
			...ctxFor("").refs.purchases,
			["r1", { id: ID.rent, title: "a friend · 140 000 Ft · Sun 1 Nov" }],
		]),
	};
	const ctx = ctxFor("that 140 000 transfer was rent", { refs });
	const card = cardOf(
		await call("categorise", { purchase: "r1", category: "rent" }, ctx),
	);
	assert.deepEqual(card.action, {
		type: "payment_set",
		side: "out",
		id: ID.rent,
		category: "rent",
		note: "that 140 000 transfer was rent",
	});
	const unnamed = await call(
		"categorise",
		{ purchase: "r1", category: "rent" },
		ctxFor("that one was rent", { refs }),
	);
	assert.ok("ask" in unnamed);
	const { pack } = ctxFor("");
	assert.deepEqual(
		await call("categorise", { purchase: "r7", category: "rent" }, ctx),
		{ ask: whichPurchase(pack.recent) },
	);
});

test("viewing purchase is pointed at", async () => {
	const viewing = { pack: { viewing: { screen: "purchase", purchase: "p2" } } };
	const card = cardOf(
		await call(
			"categorise",
			{ purchase: "p2", category: "groceries" },
			ctxFor("Change this one to groceries", viewing as never),
		),
	);
	assert.ok(card.action.type === "payment_set");
	assert.equal(card.action.id, ID.uber);
	const notOpen = await call(
		"categorise",
		{ purchase: "p2", category: "groceries" },
		ctxFor("Change this one to groceries"),
	);
	assert.ok("ask" in notOpen);
});

test("label_person makes a words-only rule", async () => {
	const question = "Bence is my brother, he pays me back later";
	const card = cardOf(
		await call(
			"label_person",
			{ purchase: "p3", words: "my brother" },
			ctxFor(question),
		),
	);
	assert.deepEqual(card.action, {
		type: "rule_set",
		like: { side: "out", id: ID.friend },
		category: "",
		note: question,
	});
	assert.equal(JSON.stringify(card).toLowerCase().includes("kovacs"), false);
	const shop = await call(
		"label_person",
		{ purchase: "p1", words: "my favourite bar" },
		ctxFor("Cooltour Bar is my favourite bar"),
	);
	assert.ok("ask" in shop);
	const unheard = await call(
		"label_person",
		{ purchase: "p3", words: "landlord" },
		ctxFor(question),
	);
	assert.ok("ask" in unheard);
});

test("open_deck makes no card and asks the answer to open the deck", async () => {
	const out = await call("open_deck", {}, ctxFor("help me sort my purchases"));
	assert.deepEqual(out, { open: "questions" });
});

const question = {
	id: "q1",
	title: "Gaspar Anna",
	names: ["Gaspar Anna"],
	count: 3,
	total: { amount: "9000.00", currency: "HUF" },
	question: "Who is Gaspar Anna?",
	offer: {
		type: "limit",
		originalWords: "less delivery",
		subject: "delivery",
		cap: { amount: "20000.00", currency: "HUF" },
		period: "week",
	},
	offerLabel: "Limit delivery to 20000 a week",
} as unknown as Awaited<
	ReturnType<
		typeof import("../../src/lib/categorise/questions").moneyQuestionsFor
	>
>[number];

test("teach_answer turns an open question's offer into a goal card", async () => {
	const tool = writeTools(fakes(), async () => [question]).find(
		(t) => t.name === "teach_answer",
	);
	assert.ok(tool);
	const out = await tool.card({ question: "q1" }, ctxFor("yes do that"));
	assert.ok("card" in out);
	assert.equal(out.card.action.type, "goal_add");
	const none = await tool.card({ question: "nope" }, ctxFor("yes do that"));
	assert.ok("ask" in none);
});

test("the answer to the money in picker is matched with the question before it", async () => {
	const older = {
		...salary,
		id: ID.in2,
		occurredAt: new Date("2026-11-03T09:00:00Z"),
	};
	const both = { moneyIn: async () => [older, salary] };
	const reply = ctxFor("the one on 3 Nov");
	assert.deepEqual(
		await call(
			"money_in_set",
			{ category: "salary", date: "2026-11-03" },
			reply,
			both,
		),
		{ ask: MONEY_IN_NONE },
	);
	const card = cardOf(
		await call(
			"money_in_set",
			{ category: "salary", date: "2026-11-03" },
			{ ...reply, earlier: "That 50 000 was my salary" },
			both,
		),
	);
	assert.deepEqual(card.action, {
		type: "payment_set",
		side: "in",
		id: ID.in2,
		category: "salary",
	});
});

test("an uncategorised shop the purchases tool found by name can be acted on by its ref", async () => {
	const kisbolt = row(
		uuid(20),
		"KISBOLT 0042",
		"1800.00",
		null,
		"2026-11-20T09:00:00Z",
	);
	const over = {
		purchasesByIds: async (_u: string, ids: string[]) =>
			[kisbolt].filter((r) => ids.includes(r.id)),
	};
	const refsWith = (named: boolean) => ({
		purchases: new Map([
			...ctxFor("").refs.purchases,
			[
				"r1",
				{
					id: kisbolt.id,
					title: "A purchase · 1 800 Ft · Fri 20 Nov",
					...(named && { named: true as const }),
				},
			],
		]),
	});
	const question = "everything at kisbolt is groceries";
	const card = cardOf(
		await call(
			"categorise_shop",
			{ purchase: "r1", category: "groceries" },
			ctxFor(question, { refs: refsWith(true) }),
			over,
		),
	);
	assert.ok(card.action.type === "rule_set");
	assert.deepEqual(card.action.like, { side: "out", id: kisbolt.id });
	assert.ok(!/kisbolt/i.test(JSON.stringify(card)));
	const unnamed = await call(
		"categorise_shop",
		{ purchase: "r1", category: "groceries" },
		ctxFor(question, { refs: refsWith(false) }),
		over,
	);
	assert.ok("ask" in unnamed);
});

test("label_person keeps the category the person already has", async () => {
	const question = "Bence is my brother, he pays me back later";
	const card = cardOf(
		await call(
			"label_person",
			{ purchase: "p3", words: "my brother" },
			ctxFor(question),
			{ state: async () => ({ category: "gift", note: null, goalId: null }) },
		),
	);
	assert.deepEqual(card.action, {
		type: "rule_set",
		like: { side: "out", id: ID.friend },
		category: "gift",
		note: question,
	});
});

test("goal_add for a limit the user already has becomes an update", async () => {
	const limit: Goal = {
		id: ID.g1,
		type: "limit",
		originalWords: "less delivery",
		subject: "delivery",
		cap: { amount: "20000.00", currency: "HUF" },
		period: "week",
	} as Goal;
	const ctx = ctxFor("keep delivery under 15 000 a week", {
		refs: { goals: new Map([["g1", limit]]) },
	});
	const card = cardOf(
		await call(
			"goal_add",
			{
				draft: {
					type: "limit",
					originalWords: "keep delivery under 15 000 a week",
					subject: "delivery",
					cap: { amount: "15000.00", currency: "HUF" },
					period: "week",
				},
			},
			ctx,
		),
	);
	assert.ok(card.action.type === "goal_update");
	assert.equal(card.action.goalId, ID.g1);
});

test("#240: goal_add sizes a limit from the user's spending, or asks for the usual", async () => {
	const draft = {
		type: "limit",
		originalWords: "15000 less a week on delivery",
		subject: "delivery",
		cap: { amount: "15000", currency: "HUF" },
		period: "week",
	};
	// No data for this user: Moosa asks once instead of guessing.
	const asked = await call("goal_add", { draft }, ctxFor(draft.originalWords));
	assert.ok("ask" in asked);
	assert.match(asked.ask, /^I don't know your usual on food delivery yet/);
	// The answer to that question is the usual: 50 000 − 15 000.
	const ctx = {
		...ctxFor("about 50 000"),
		history: [
			{ from: "user" as const, text: draft.originalWords },
			{ from: "moosa" as const, text: asked.ask },
		],
	};
	const card = cardOf(await call("goal_add", { draft }, ctx));
	assert.ok(card.action.type === "goal_add");
	assert.ok(card.action.goal.type === "limit");
	assert.equal(card.action.goal.cap.amount, "35000");
	assert.equal(card.action.goal.cut?.amount, "15000");
});
