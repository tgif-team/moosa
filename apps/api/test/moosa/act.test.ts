import assert from "node:assert/strict";
import { test } from "node:test";
import {
	ASK_WHICH_KIND,
	proposalsFor,
	whichPurchase,
} from "../../src/lib/moosa/act";
import {
	type AskPack,
	type AskReply,
	NO_ACTION,
	NO_REFS,
} from "../../src/lib/moosa/ask";

const WOLT_ID = "11111111-1111-4111-8111-111111111111";
const LIDL_ID = "22222222-2222-4222-8222-222222222222";

const recent = [
	{
		ref: "p1",
		day: "today",
		time: "12:00",
		merchant: "Lidl",
		category: "groceries",
		amount: "3000.00",
		currency: "HUF",
	},
	{
		ref: "p2",
		day: "yesterday",
		time: "19:00",
		merchant: "Wolt",
		category: "food delivery",
		amount: "4890.00",
		currency: "HUF",
	},
	{
		ref: "p3",
		day: "Thursday",
		time: null,
		merchant: null,
		category: null,
		amount: "500.00",
		currency: "HUF",
	},
];

const ctx = {
	question: "yesterday's Wolt was planned",
	pack: { recent } as unknown as AskPack,
	refs: {
		...NO_REFS,
		purchases: new Map([
			["p1", { id: LIDL_ID, title: "Lidl · 3 000 Ft · today" }],
			["p2", { id: WOLT_ID, title: "Wolt · 4 890 Ft · yesterday" }],
		]),
	},
};

const act = (over: Partial<AskReply["action"]>) =>
	proposalsFor({ ...NO_ACTION, ...over }, ctx);

test("a named purchase and a reason become one card", () => {
	assert.deepEqual(
		act({ type: "purchase_context", ref: "p2", contextKind: "planned" }),
		{
			cards: [
				{
					body: "Save this?",
					title: "Wolt · 4 890 Ft · yesterday",
					detail: "Planned it",
					confirm: "Save it",
					action: {
						type: "purchase_context",
						transactionId: WOLT_ID,
						kind: "planned",
						note: "yesterday's Wolt was planned",
					},
				},
			],
		},
	);
});

test("no purchase or no reason asks back instead of guessing", () => {
	assert.deepEqual(
		act({ type: "purchase_context", ref: "p9", contextKind: "planned" }),
		{
			line: "Which purchase do you mean? The latest are Lidl today and Wolt yesterday.",
			reason: "clarify",
		},
	);
	assert.deepEqual(
		act({ type: "purchase_context", ref: "p2", contextKind: "unclear" }),
		{ line: ASK_WHICH_KIND, reason: "clarify" },
	);
	assert.equal(
		whichPurchase([]),
		"I don't see a purchase from the last 7 days to attach that to.",
	);
});

test("a long message is cut to a note of 280", () => {
	const out = proposalsFor(
		{ ...NO_ACTION, type: "purchase_context", ref: "p2", contextKind: "treat" },
		{ ...ctx, question: "x".repeat(300) },
	);
	assert.equal(
		"cards" in out &&
			out.cards[0]?.action.type === "purchase_context" &&
			out.cards[0].action.note?.length,
		280,
	);
});
