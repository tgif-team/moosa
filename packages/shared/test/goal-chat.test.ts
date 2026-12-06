import assert from "node:assert/strict";
import { test } from "node:test";
import {
	GOAL_CHAT_MAX,
	moosaAnswerSchema,
	moosaMessageSchema,
	parseGoalChat,
} from "../src/index";

const limit = {
	type: "limit",
	originalWords: "less delivery",
	subject: "delivery",
	cap: { amount: "8000", currency: "HUF" },
	period: "week",
};
const drafts = { type: "goal_drafts", goals: [limit] };
const followUp = { type: "goal_follow_up", body: "How much a week?" };
const used = {
	type: "goal_used",
	seq: 4,
	card: 0,
	title: "Up to 8 000 Ft a week on delivery",
};

test("each goal chat shape parses from its JSON", () => {
	for (const m of [
		drafts,
		followUp,
		used,
		{ ...used, replaced: "Old goal" },
		{ ...used, saving: true },
	])
		assert.deepEqual(parseGoalChat(JSON.stringify(m)), m);
});

test("plain text and other JSON are not goal chat messages", () => {
	for (const content of [
		"less delivery",
		"{",
		"8000",
		JSON.stringify({ type: "answer", body: "Hi" }),
		JSON.stringify({ type: "goal_drafts", goals: [] }),
		JSON.stringify({ ...drafts, goals: [limit, limit, limit, limit] }),
		JSON.stringify({ ...used, card: 3 }),
		JSON.stringify({ ...used, seq: -1 }),
	])
		assert.equal(parseGoalChat(content), null);
});

test("no goal chat shape is a Moosa answer or a Moosa message", () => {
	for (const m of [drafts, followUp, used]) {
		assert.equal(moosaAnswerSchema.safeParse(m).success, false);
		assert.equal(moosaMessageSchema.safeParse(m).success, false);
	}
});

test("the goal chat limit is 300 characters", () => {
	assert.equal(GOAL_CHAT_MAX, 300);
});
