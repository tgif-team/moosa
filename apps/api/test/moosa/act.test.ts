import assert from "node:assert/strict";
import { test } from "node:test";
import type { CreateGoal, Goal, PurchaseContextKind } from "@moosa/shared";
import {
	type ActContext,
	type Acted,
	ASK_GOALS_FULL,
	ASK_ONLY_GOAL,
	ASK_WHICH_GOAL,
	ASK_WHICH_KIND,
	ASK_WHICH_PATTERN,
	goalCards,
	goalLine,
	goalRemoveCard,
	patternCard,
	purchaseContextCard,
	whichPurchase,
} from "../../src/lib/moosa/act";
import { type AskPack, NO_REFS } from "../../src/lib/moosa/ask";
import { CHAT_CONTEXT_CLOSED_MESSAGE } from "../../src/lib/purchase-context/rules";

const WOLT_ID = "11111111-1111-4111-8111-111111111111";
const PATTERN_ID = "88888888-8888-4888-8888-888888888888";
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

const money = (amount: string) => ({ amount, currency: "HUF" });
const limit = (
	subject: string,
	cap: string,
	period: "day" | "week" | "month",
): CreateGoal => ({
	type: "limit",
	originalWords: "x",
	subject,
	cap: money(cap),
	period,
});
const swap = (
	situation: string,
	avoid: string,
	prefer: string,
): CreateGoal => ({
	type: "swap",
	originalWords: "x",
	situation,
	avoid,
	prefer,
});
const save = (target: string, by: string, originalWords = ""): CreateGoal => ({
	type: "save_toward",
	originalWords,
	target: money(target),
	by,
});
const delivery = {
	...limit("delivery", "10000", "week"),
	id: "33333333-3333-4333-8333-333333333333",
} as Goal;
const gym = {
	...swap("gym days", "fast_food", "groceries"),
	id: "44444444-4444-4444-8444-444444444444",
} as Goal;
const saveGoal = {
	...save("50000", "2027-01-01"),
	id: "55555555-5555-4555-8555-555555555555",
} as Goal;

const ctx = {
	question: "yesterday's Wolt was planned",
	pack: { recent } as unknown as AskPack,
	goals: [delivery, gym],
	refs: {
		...NO_REFS,
		patterns: new Map([
			["n1", { id: PATTERN_ID, what: "fast food on long Tuesdays" }],
		]),
		goals: new Map([
			["g1", delivery],
			["g2", gym],
		]),
		purchases: new Map([
			["p1", { id: LIDL_ID, title: "Lidl · 3 000 Ft · today" }],
			["p2", { id: WOLT_ID, title: "Wolt · 4 890 Ft · yesterday" }],
		]),
	},
};

type Action = {
	type: "purchase_context" | "goal_remove" | "pattern_answer";
	ref: string | null;
	contextKind?: PurchaseContextKind | "unclear";
	verdict?: "none" | "yes" | "tweak" | "fine";
};

const cardFor = (a: Action, c: ActContext): Acted =>
	a.type === "purchase_context"
		? purchaseContextCard(a.ref, a.contextKind ?? "unclear", c)
		: a.type === "goal_remove"
			? goalRemoveCard(a.ref, c)
			: patternCard(a.ref, a.verdict ?? "none", c);

const act = (a: Action) => cardFor(a, ctx);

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
	const out = cardFor(
		{ type: "purchase_context", ref: "p2", contextKind: "treat" },
		{ ...ctx, question: `Wolt ${"x".repeat(300)}` },
	);
	assert.equal(
		"cards" in out &&
			out.cards[0]?.action.type === "purchase_context" &&
			out.cards[0].action.note?.length,
		280,
	);
});

const oneGoalCtx = {
	...ctx,
	goals: [delivery],
	refs: { ...ctx.refs, goals: new Map([["g1", delivery]]) },
};

test("a goal reads as one line", () => {
	assert.equal(
		goalLine(limit("delivery", "8000", "week")),
		"At most 8 000 Ft a week on food delivery",
	);
	assert.equal(
		goalLine(swap("gym days", "fast_food", "groceries")),
		"Gym days: groceries instead of fast food",
	);
	assert.equal(
		goalLine(save("100000", "2027-06-01")),
		"Save 100 000 Ft by 1 June 2027",
	);
	assert.equal(
		goalLine({
			type: "save_toward",
			originalWords: "car",
			target: { amount: "15000", currency: "HUF" },
			by: "2026-12-13",
			every: "week",
			until: "2027-06-30",
		}),
		"Car: save 15 000 Ft every week until 30 June 2027",
	);
});

test("a saving goal's line starts with what it is for (#227)", () => {
	const weekly = (words: string): CreateGoal =>
		({
			...save("15000", "2026-12-13", words),
			every: "week",
		}) as CreateGoal;
	assert.equal(
		goalLine(weekly("Car maintenance fund")),
		"Car maintenance fund: save 15 000 Ft every week",
	);
	assert.equal(
		goalLine(save("100000", "2027-06-01", "Save for a trip")),
		"Save for a trip: 100 000 Ft by 1 June 2027",
	);
	assert.equal(
		goalLine(save("100000", "2027-06-01", "Saving for a car")),
		"Saving for a car: 100 000 Ft by 1 June 2027",
	);
	assert.equal(
		goalLine(save("100000", "2027-06-01", "Savings for Lisbon")),
		"Savings for Lisbon: 100 000 Ft by 1 June 2027",
	);
	assert.equal(
		goalLine(save("300000", "2027-06-01", "Lisszaboni út")),
		"Lisszaboni út: save 300 000 Ft by 1 June 2027",
	);
	assert.equal(
		goalLine(save("300000", "2027-06-01", "“Lisbon trip”")),
		"Lisbon trip: save 300 000 Ft by 1 June 2027",
	);
	assert.equal(
		goalLine(save("300000", "2027-06-01", "car fund")),
		"Car fund: save 300 000 Ft by 1 June 2027",
	);
});

test("a saving goal with no purpose worth showing reads as before", () => {
	const weekly = (words: string): CreateGoal =>
		({
			...save("15000", "2026-12-13", words),
			every: "week",
		}) as CreateGoal;
	for (const words of [
		"",
		"   ",
		"-",
		"Saving",
		"Save money",
		"Save 15 000 Ft every week",
	])
		assert.equal(goalLine(weekly(words)), "Save 15 000 Ft every week", words);
});

test("a change to a saving goal shows the words it keeps (#227)", () => {
	const carFund = {
		...save("15000", "2026-12-13", "Car maintenance fund"),
		every: "week",
		id: "66666666-6666-4666-8666-666666666666",
	} as Goal;
	const draft = {
		...save("20000", "2026-12-13", "Save more"),
		every: "week",
	} as CreateGoal;
	const out = goalCards([draft], [delivery, carFund]);
	assert.ok("cards" in out);
	assert.equal(
		out.cards[0]?.title,
		"Car maintenance fund: save 20 000 Ft every week",
	);
	assert.equal(
		out.cards[0]?.detail,
		"replaces: Car maintenance fund: save 15 000 Ft every week",
	);
	assert.deepEqual(out.cards[0]?.action, {
		type: "goal_update",
		goalId: carFund.id,
		goal: { ...draft, originalWords: "Car maintenance fund" },
	});
});

test("a draft about something the user already has a goal for changes it; otherwise it is added", () => {
	const changed = goalCards(
		[limit("delivery", "8000", "week")],
		[delivery, gym],
	);
	assert.ok("cards" in changed);
	assert.deepEqual(changed.cards[0], {
		body: "Change this goal?",
		title: "At most 8 000 Ft a week on food delivery",
		detail: "replaces: At most 10 000 Ft a week on food delivery",
		confirm: "Change it",
		action: {
			type: "goal_update",
			goalId: delivery.id,
			goal: limit("delivery", "8000", "week"),
		},
	});
	const added = goalCards([limit("coffee", "5000", "week")], [delivery, gym]);
	assert.ok(
		"cards" in added &&
			added.cards[0]?.action.type === "goal_add" &&
			added.cards[0].confirm === "Add it",
	);
	assert.deepEqual(
		goalCards([limit("coffee", "5000", "week")], [delivery, gym, saveGoal]),
		{ line: ASK_GOALS_FULL, reason: "answered" },
	);
	const two = goalCards(
		[limit("coffee", "5000", "week"), limit("bars", "9000", "week")],
		[delivery, gym],
	);
	assert.ok("cards" in two && two.cards.length === 1);
});

test("a goal change keeps the goal's own words and takes cap and period from the draft", () => {
	const mine = { ...delivery, originalWords: "spend less on delivery" } as Goal;
	const changed = goalCards(
		[
			{
				...limit("delivery", "8000", "month"),
				originalWords: "Delivery limit",
			},
		],
		[mine, gym],
	);
	assert.ok("cards" in changed);
	assert.equal(
		changed.cards[0]?.title,
		"At most 8 000 Ft a month on food delivery",
	);
	assert.deepEqual(changed.cards[0]?.action, {
		type: "goal_update",
		goalId: delivery.id,
		goal: {
			...limit("delivery", "8000", "month"),
			originalWords: "spend less on delivery",
		},
	});
});

test("removing asks which, refuses the last, or offers a card", () => {
	assert.deepEqual(act({ type: "goal_remove", ref: null }), {
		line: ASK_WHICH_GOAL,
		reason: "clarify",
	});
	assert.deepEqual(cardFor({ type: "goal_remove", ref: "g1" }, oneGoalCtx), {
		line: ASK_ONLY_GOAL,
		reason: "answered",
	});
	const out = act({ type: "goal_remove", ref: "g1" });
	assert.ok(
		"cards" in out &&
			out.cards[0]?.confirm === "Remove it" &&
			out.cards[0].action.type === "goal_remove",
	);
});

test("a pattern answer becomes a card, an unclear one asks back", () => {
	assert.deepEqual(
		act({ type: "pattern_answer", ref: "n1", verdict: "fine" }),
		{
			cards: [
				{
					body: "Mark this as fine for you?",
					title: "Fast food on long Tuesdays",
					detail:
						"I'll stop bringing it up, and these purchases count as a treat on purpose in your score, up to any limit you've set for them.",
					confirm: "It's fine",
					action: {
						type: "pattern_answer",
						patternId: PATTERN_ID,
						verdict: "fine",
					},
				},
			],
		},
	);
	const yes = act({ type: "pattern_answer", ref: "n1", verdict: "yes" });
	assert.ok("cards" in yes);
	assert.equal(yes.cards[0]?.body, "Work on this one?");
	assert.equal(yes.cards[0]?.detail, "I'll draft a goal for it.");
	assert.equal(yes.cards[0]?.confirm, "Yes");
	for (const over of [
		{ ref: "n9", verdict: "fine" as const },
		{ ref: "n1", verdict: "none" as const },
	])
		assert.deepEqual(act({ type: "pattern_answer", ...over }), {
			line: ASK_WHICH_PATTERN,
			reason: "clarify",
		});
});

const wolt = {
	ref: "p1",
	day: "yesterday",
	time: "19:00",
	merchant: "Wolt",
	category: "food delivery",
	amount: "5090.00",
	currency: "HUF",
};
const lidl = {
	ref: "p2",
	day: "Thursday",
	time: "12:00",
	merchant: "Lidl",
	category: "groceries",
	amount: "3000.00",
	currency: "HUF",
};
const namedCtx = (
	question: string,
	history: { from: "user" | "moosa"; text: string }[] = [],
	pack: unknown[] = [wolt, lidl],
	settled = false,
) => ({
	question,
	history,
	goals: [],
	pack: { recent: pack } as unknown as AskPack,
	refs: {
		...NO_REFS,
		purchases: new Map([
			["p1", { id: WOLT_ID, title: "Wolt \u00b7 5 090 Ft", settled }],
			["p2", { id: LIDL_ID, title: "Lidl \u00b7 3 000 Ft" }],
		]),
	},
});
const plannedP1 = {
	type: "purchase_context" as const,
	ref: "p1",
	contextKind: "planned" as const,
};
const asks = (out: unknown) =>
	typeof out === "object" &&
	out !== null &&
	"line" in out &&
	String(out.line).startsWith("Which purchase do you mean?") &&
	"reason" in out &&
	out.reason === "clarify";

test("a model ref alone is not enough: the words must name the purchase", () => {
	assert.ok(asks(cardFor(plannedP1, namedCtx("that was planned"))));
});

test("the shop, a category word, or an earlier Moosa line names it", () => {
	assert.ok("cards" in cardFor(plannedP1, namedCtx("the Wolt was planned")));
	assert.ok(
		"cards" in cardFor(plannedP1, namedCtx("yesterday's delivery was planned")),
	);
	assert.ok(
		"cards" in
			cardFor(
				plannedP1,
				namedCtx("that was planned", [
					{ from: "moosa", text: "You spent 5 090 Ft at Wolt yesterday." },
				]),
			),
	);
});

test("Moosa's own which-purchase question never names a purchase", () => {
	assert.ok(
		asks(
			cardFor(
				plannedP1,
				namedCtx("that was planned", [
					{
						from: "moosa",
						text: "Which purchase do you mean? The latest are Wolt and Lidl.",
					},
				]),
			),
		),
	);
});

test("an amount in the words names a purchase", () => {
	assert.ok(
		"cards" in cardFor(plannedP1, namedCtx("the 5090 one was planned")),
	);
});

test("a purchase already saved with that reason is said so, no card", () => {
	const out = cardFor(
		plannedP1,
		namedCtx("the Wolt was planned", [], [{ ...wolt, said: "planned" }, lidl]),
	);
	assert.ok("line" in out);
	assert.ok(out.line.startsWith("That one is already saved: Wolt"));
	assert.equal(out.reason, "answered");
	assert.ok(!("cards" in out));
});

test("which-purchase lists unsaid purchases first", () => {
	assert.equal(
		whichPurchase([{ ...wolt, said: "planned" }, lidl] as never),
		"Which purchase do you mean? The latest are Lidl Thursday and Wolt yesterday.",
	);
});

test("a settled purchase says the chat window is closed", () => {
	const out = cardFor(
		plannedP1,
		namedCtx("the Wolt was planned", [], [wolt, lidl], true),
	);
	assert.deepEqual(out, {
		line: CHAT_CONTEXT_CLOSED_MESSAGE,
		reason: "answered",
	});
});
