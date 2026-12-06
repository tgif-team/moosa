import assert from "node:assert/strict";
import { test } from "node:test";
import type { CreateGoal } from "@moosa/shared";
import {
	awaitingReply,
	canAdd,
	doneLine,
	draftReply,
	GREETING,
	goalThreadItems,
	isStale,
} from "../lib/goal-chat";

const limit: CreateGoal = {
	type: "limit",
	subject: "delivery",
	cap: { amount: "20000", period: "month" },
	originalWords: "less delivery",
} as CreateGoal;

const delivery: CreateGoal = {
	type: "limit",
	originalWords: "less delivery",
	subject: "delivery",
	cap: { amount: "10000", currency: "HUF" },
	period: "week",
};
const you = (seq: number, content: string, time?: string) => ({
	seq,
	senderId: "u1",
	content,
	...(time && { time }),
});
const moosa = (seq: number, json: unknown) => ({
	seq,
	senderId: "moosa",
	content: JSON.stringify(json),
});
const drafts = (seq: number, goals = [delivery]) =>
	moosa(seq, { type: "goal_drafts", goals });
const used = (
	seq: number,
	of: number,
	card = 0,
	replaced?: string,
	saving?: true,
) =>
	you(
		seq,
		JSON.stringify({
			type: "goal_used",
			seq: of,
			card,
			title: "T",
			...(replaced && { replaced }),
			...(saving && { saving }),
		}),
	);

test("goal chat: Moosa opens by asking what to change", () => {
	assert.equal(
		GREETING,
		"What would you like to change? You could add a goal, or tell me what isn't working with one you have.",
	);
});

test("goal chat: a follow-up question becomes Moosa's reply, with no cards", () => {
	assert.deepEqual(draftReply({ followUp: "How much a month?" }), {
		text: "How much a month?",
		suggestions: [],
	});
});

test("goal chat: drafted goals come with no stock sentence, at most three", () => {
	assert.deepEqual(draftReply({ goals: [limit] }), {
		text: "",
		suggestions: [limit],
	});
	assert.equal(
		draftReply({ goals: [limit, limit, limit, limit] }).suggestions.length,
		3,
	);
	assert.equal(draftReply({ goals: [limit], body: "Yes." }).text, "Yes.");
});

test("goal chat: a goal can be added only while there are fewer than three", () => {
	assert.equal(canAdd(0), true);
	assert.equal(canAdd(2), true);
	assert.equal(canAdd(3), false);
});

test("goal chat: Moosa confirms an added or swapped goal", () => {
	assert.equal(
		doneLine("Up to 20 000 Ft"),
		"Done. “Up to 20 000 Ft” is one of your goals now.",
	);
	assert.equal(
		doneLine("Up to 20 000 Ft", "Save 100 000 Ft"),
		"Done. “Up to 20 000 Ft” replaces “Save 100 000 Ft”.",
	);
});

test("goal thread: text, drafts and a follow-up become bubbles in order", () => {
	assert.deepEqual(
		goalThreadItems(
			[
				drafts(2),
				you(1, "less delivery", "2026-12-05T10:00:00.000Z"),
				moosa(3, { type: "goal_follow_up", body: "How much?" }),
				drafts(2),
			],
			"u1",
		),
		[
			{
				key: "1",
				seq: 1,
				kind: "you",
				text: "less delivery",
				time: "2026-12-05T10:00:00.000Z",
			},
			{
				key: "2",
				seq: 2,
				kind: "drafts",
				text: "",
				cards: [{ card: delivery, used: false }],
				live: true,
			},
			{ key: "3", seq: 3, kind: "follow_up", text: "How much?" },
		],
	);
});

test("goal thread: only the newest drafts are live", () => {
	const items = goalThreadItems([drafts(2), drafts(4)], "u1");
	assert.equal(items[0]?.live, false);
	assert.equal(items[1]?.live, true);
});

test("goal thread: a marker marks its card used and becomes the done line", () => {
	const items = goalThreadItems(
		[drafts(2, [delivery, delivery]), used(3, 2, 1)],
		"u1",
	);
	assert.deepEqual(
		items[0]?.cards?.map((c) => c.used),
		[false, true],
	);
	assert.deepEqual(items[1], {
		key: "3",
		seq: 3,
		kind: "done",
		text: doneLine("T"),
	});
});

test("goal chat: a saved saving goal says it is a saving goal (#227)", () => {
	assert.equal(
		doneLine("Car maintenance fund, 15 000 Ft every week", undefined, true),
		"Done. New saving goal: Car maintenance fund, 15 000 Ft every week.",
	);
	assert.equal(
		doneLine("15 000 Ft every week", undefined, true),
		"Done. New saving goal: 15 000 Ft every week.",
	);
	assert.equal(
		doneLine(
			"Car maintenance fund, 15 000 Ft every week",
			"Up to 8 000 Ft a week on food delivery",
			true,
		),
		"Done. New saving goal: Car maintenance fund, 15 000 Ft every week. It replaces “Up to 8 000 Ft a week on food delivery”.",
	);
});

test("goal thread: a saving marker gets the saving done line", () => {
	const items = goalThreadItems([drafts(2), used(3, 2, 0, "Old", true)], "u1");
	assert.equal(items[1]?.text, doneLine("T", "Old", true));
	assert.equal(items[1]?.text, "Done. New saving goal: T. It replaces “Old”.");
});

test("goal thread: a swap marker names the replaced goal", () => {
	const items = goalThreadItems([drafts(2), used(3, 2, 0, "Old")], "u1");
	assert.equal(items[1]?.text, doneLine("T", "Old"));
});

test("goal thread: a marker that points nowhere still shows the done line", () => {
	const items = goalThreadItems([drafts(2), used(3, 99), used(4, 2, 2)], "u1");
	assert.equal(items.length, 3);
	assert.equal(items[0]?.cards?.[0]?.used, false);
	assert.deepEqual(
		items.map((i) => i.kind),
		["drafts", "done", "done"],
	);
});

test("goal thread: JSON typed by the user stays the user's bubble", () => {
	const content = JSON.stringify({ type: "goal_drafts", goals: [delivery] });
	const items = goalThreadItems([you(1, content)], "u1");
	assert.equal(items.length, 1);
	assert.equal(items[0]?.kind, "you");
	assert.equal(items[0]?.text, content);
	assert.equal(items[0]?.cards, undefined);
});

test("goal thread: other senders and unknown Moosa JSON are dropped", () => {
	assert.deepEqual(
		goalThreadItems(
			[
				moosa(1, { type: "answer", body: "Hi" }),
				{ seq: 2, senderId: "system", content: "{}" },
				{ seq: 3, senderId: "moosa", content: "not json" },
			],
			"u1",
		),
		[],
	);
	assert.deepEqual(goalThreadItems([you(1, "x")], undefined), []);
});

test("goal thread: a marker from Moosa's side is not trusted", () => {
	const items = goalThreadItems(
		[drafts(2), moosa(3, { type: "goal_used", seq: 2, card: 0, title: "T" })],
		"u1",
	);
	assert.equal(items.length, 1);
	assert.equal(items[0]?.cards?.[0]?.used, false);
});

test("typing lasts until Moosa's own reply", () => {
	const items = goalThreadItems([you(5, "x"), used(6, 2)], "u1");
	const withDrafts = goalThreadItems(
		[you(5, "x"), used(6, 2), drafts(7)],
		"u1",
	);
	assert.equal(awaitingReply(items, null), false);
	assert.equal(awaitingReply(items, 5), true);
	assert.equal(awaitingReply(withDrafts, 5), false);
	assert.equal(awaitingReply(withDrafts, 7), true);
});

test("a reply that lands after the timeout ends the wait", () => {
	const items = goalThreadItems([you(5, "hi")], "u1");
	const late = goalThreadItems([you(5, "hi"), drafts(7)], "u1");
	assert.equal(awaitingReply(items, 5), true);
	assert.equal(awaitingReply(late, 5), false);
});

test("goal thread: a marker naming drafts that come later gives just the done line", () => {
	const items = goalThreadItems([you(2, "x"), used(3, 9), drafts(9)], "u1");
	assert.deepEqual(
		items.map((i) => [i.kind, i.seq]),
		[
			["you", 2],
			["done", 3],
			["drafts", 9],
		],
	);
	assert.equal(items[2]?.cards?.[0]?.used, false);
});

test("goal thread: a negative or fractional card is not a marker and marks nothing", () => {
	for (const card of [-1, 0.5]) {
		const items = goalThreadItems([drafts(1), used(2, 1, card)], "u1");
		assert.deepEqual(
			items.map((i) => i.kind),
			["drafts", "you"],
		);
		assert.equal(items[0]?.cards?.[0]?.used, false);
	}
});

test("the greeting returns when the thread is stale", () => {
	const now = new Date("2026-12-05T12:00:00.000Z");
	assert.equal(isStale([], now), true);
	assert.equal(
		isStale(
			goalThreadItems([you(1, "x", "2026-12-05T11:45:00.000Z")], "u1"),
			now,
		),
		true,
	);
	assert.equal(
		isStale(
			goalThreadItems([you(1, "x", "2026-12-05T11:46:00.000Z")], "u1"),
			now,
		),
		false,
	);
	assert.equal(isStale(goalThreadItems([you(1, "x")], "u1"), now), false);
});

test("goal chat: Moosa's own line replaces the stock one above a card", () => {
	const items = goalThreadItems(
		[
			moosa(1, {
				type: "goal_drafts",
				goals: [delivery],
				body: "Yes, that helps.",
			}),
		],
		"u1",
	);
	assert.equal(items[0]?.text, "Yes, that helps.");
	assert.equal(items[0]?.cards?.length, 1);
});
