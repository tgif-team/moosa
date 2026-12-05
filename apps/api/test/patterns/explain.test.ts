import assert from "node:assert/strict";
import { test } from "node:test";
import type { StructuredClient } from "../../src/lib/llm-seam";
import {
	EXPLAIN_TASK,
	explainInput,
	guardSentence,
	makeExplainer,
	ruleSentence,
} from "../../src/lib/patterns/explain";
import { found } from "./fixtures";

const input = explainInput(found());
assert.ok(input);

test("the model input holds counts, the situation, the category and the weekly cost only", () => {
	assert.deepEqual(input, {
		situation: "long Tuesdays",
		category: "fast food",
		matched: 4,
		of: 5,
		weeklyCost: { amount: "3875", currency: "HUF" },
	});
	assert.doesNotMatch(JSON.stringify(input), /secret/i);
});

test("a free-text category is never sent", () => {
	assert.equal(explainInput(found({ category: "otp_card_4411" })), null);
});

test("the rule sentence says the count and the weekly cost", () => {
	assert.equal(
		ruleSentence(found()),
		"4 of your last 5 long Tuesdays included fast food. That is about 3 875 Ft a week.",
	);
	assert.equal(
		ruleSentence(found({ weeklyCost: { amount: "0", currency: "HUF" } })),
		"4 of your last 5 long Tuesdays included fast food.",
	);
});

test("the model is asked for money the way the rule sentence writes it", () => {
	assert.match(EXPLAIN_TASK, /a space between thousands/);
	assert.match(EXPLAIN_TASK, /"8 000 Ft"/);
	assert.doesNotMatch(EXPLAIN_TASK, /comma/);
	// What the prompt asks for passes the guard.
	const asked =
		"4 of your last 5 long Tuesdays included fast food. That is about 3 875 Ft a week.";
	assert.equal(guardSentence(asked, input), asked);
	assert.ok(ruleSentence(found()).includes("3 875 Ft"));
});

test("the guard keeps a faithful rewording", () => {
	for (const text of [
		"4 of your last 5 long Tuesdays ended with fast food. It comes to about 3,875 Ft a week.",
		"4 of your last 5 long Tuesdays ended with fast food. It comes to about 3 875 Ft a week.",
		"4 out of your last 5 long Tuesdays included fast food.",
	])
		assert.equal(guardSentence(text, input), text);
});

test("the guard refuses everything else", () => {
	const start = "4 of your last 5 long Tuesdays included fast food.";
	for (const text of [
		null,
		"",
		"Fast food again.",
		"5 of your last 4 long Tuesdays included fast food.",
		"4 of your last 5 long Fridays included fast food.",
		"4 of your last 5 long Tuesdays included coffee.",
		`${start} That is 15,500 Ft a month.`,
		`${start} That is about four thousand forints.`,
		`${start} It is 80% of them.`,
		`${start} This is because the day is long.`,
		`${start} You were probably tired.`,
		`${start} You always do this.`,
		`${start} That is 3,875 Ft a day.`,
		`${start} Not a healthy habit.`,
		`${start} One. Two sentences too many.`,
		`${start} ${"Very ".repeat(60)}`,
		`**${start}**`,
	])
		assert.equal(guardSentence(text, input), null, String(text));
});

test("a situation holding refused words is still allowed by name", () => {
	const other = explainInput(
		found({
			situation: {
				kind: "long_since_food",
				weekday: null,
				timeOfDay: null,
				label: "days with 6 hours between food purchases",
			},
		}),
	);
	assert.ok(other);
	const text =
		"4 of your last 5 days with 6 hours between food purchases included fast food.";
	assert.equal(guardSentence(text, other), text);
});

test("without a key no call is made", async () => {
	let calls = 0;
	const client = (async () => {
		calls++;
		return { sentence: "x" };
	}) as unknown as StructuredClient;
	assert.equal(
		await makeExplainer({ client, isLive: () => false })(input),
		null,
	);
	assert.equal(calls, 0);
	assert.equal(await makeExplainer({ client, isLive: () => true })(input), "x");
});
