import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import type { PeriodSummary } from "@moosa/shared";
import type { StructuredClient } from "../../src/lib/llm-seam";
import { computePeriod, type PeriodTx } from "../../src/lib/period/compute";
import { guardStory, storyFor, storyInput } from "../../src/lib/period/story";

const at = (date: string) => new Date(`${date}T12:00:00+01:00`);
let n = 0;
const tx = (date: string, amount: number, category: string): PeriodTx => ({
	id: `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`,
	amount,
	currency: "HUF",
	title: "Secret Shop Name",
	category,
	occurredAt: at(date),
	date,
	time: "12:00",
	fixed: false,
	person: false,
	key: "secretshop",
});

const summary = (
	txs: PeriodTx[] = [
		tx("2026-12-01", 3000, "coffee"),
		tx("2026-12-02", 2000, "groceries"),
	],
): PeriodSummary =>
	computePeriod({
		from: "2026-11-30",
		to: "2026-12-06",
		through: "2026-12-06",
		unit: "week",
		dataStart: null,
		txs,
		ins: [],
		said: new Map(),
		looks: new Map(),
		days: new Map(),
	});

// No usual, no unplanned buys, no friends: the insight is "where it went".
const COFFEE = { kind: "panel", panel: "where", category: "coffee" };

const on = { isLive: () => true };
const off = { isLive: () => false };
const saying = (sentence: string, calls?: { n: number }): StructuredClient =>
	(async () => {
		if (calls) calls.n++;
		return { sentence };
	}) as unknown as StructuredClient;

test("the model sees amounts and categories, never names", () => {
	const p = summary();
	const input = storyInput(p);
	const json = JSON.stringify(input);
	assert.doesNotMatch(json, /Secret Shop/i);
	assert.match(json, /5 000 Ft/);
	assert.match(json, /Coffee/);
});

test("guardStory accepts one plain sentence with the input's numbers", () => {
	const input = storyInput(summary());
	assert.equal(
		guardStory("  You spent 5 000 Ft, most of it on coffee.  ", input),
		"You spent 5 000 Ft, most of it on coffee.",
	);
	assert.equal(
		guardStory("Coffee led\n  your week at 60 %", input),
		"Coffee led your week at 60 %",
	);
	assert.equal(
		guardStory("Coffee led your week", input),
		"Coffee led your week",
	);
});

test("guardStory refuses invented numbers, in digits or in words", () => {
	const input = storyInput(summary());
	assert.equal(guardStory("You spent 7 000 Ft on coffee.", input), null);
	assert.equal(guardStory("You spent 12 times more than usual.", input), null);
	assert.equal(guardStory("You spent two thousand on coffee.", input), null);
});

test("guardStory refuses more than one sentence", () => {
	const input = storyInput(summary());
	assert.equal(
		guardStory("Coffee led your week. Groceries followed.", input),
		null,
	);
	assert.equal(
		guardStory("Coffee led your week! Groceries followed!", input),
		null,
	);
	assert.equal(
		guardStory("Coffee led your week? Groceries followed.", input),
		null,
	);
});

test("guardStory refuses text that is too long, empty or missing", () => {
	const input = storyInput(summary());
	assert.equal(guardStory(`Coffee ${"led ".repeat(80)}`, input), null);
	assert.equal(guardStory("a".repeat(240), input), "a".repeat(240));
	assert.equal(guardStory("a".repeat(241), input), null);
	assert.equal(guardStory("", input), null);
	assert.equal(guardStory("   ", input), null);
	assert.equal(guardStory(null, input), null);
	assert.equal(guardStory(undefined, input), null);
});

test("guardStory refuses banned words, whole words only", () => {
	const input = storyInput(summary());
	assert.equal(guardStory("That was a bad week for coffee.", input), null);
	assert.equal(guardStory("Coffee made you feel guilty.", input), null);
	assert.equal(guardStory("Please stay healthy with groceries.", input), null);
	assert.equal(
		guardStory("Coffee led the abadly named week.", input),
		"Coffee led the abadly named week.",
	);
});

test("storyFor gives the rules' headline when the model is off", async () => {
	const p = summary();
	const calls = { n: 0 };
	const story = await storyFor(randomUUID(), p, {
		...off,
		client: saying("Should never be used.", calls),
	});
	assert.deepEqual(story, {
		text: p.why.headline,
		source: "rules",
		action: COFFEE,
	});
	assert.equal(calls.n, 0);
});

test("storyFor does not ask the model about an empty period", async () => {
	const calls = { n: 0 };
	const p = summary([]);
	const story = await storyFor(randomUUID(), p, {
		...on,
		client: saying("Nothing happened this week.", calls),
	});
	assert.equal(story.source, "rules");
	assert.equal(calls.n, 0);
});

test("storyFor returns the model's sentence when it passes the guard", async () => {
	const story = await storyFor(randomUUID(), summary(), {
		...on,
		client: saying("Coffee took most of your 5 000 Ft."),
	});
	assert.deepEqual(story, {
		text: "Coffee took most of your 5 000 Ft.",
		source: "llm",
		action: COFFEE,
	});
});

test("storyFor falls back to the rules when the sentence breaks a rule", async () => {
	const p = summary();
	for (const bad of [
		"You spent 9 999 Ft on coffee.",
		"Two. Sentences.",
		"A bad week.",
	]) {
		const story = await storyFor(randomUUID(), p, {
			...on,
			client: saying(bad),
		});
		assert.deepEqual(
			story,
			{ text: p.why.headline, source: "rules", action: COFFEE },
			bad,
		);
	}
});

test("storyFor falls back when the model throws", async () => {
	const p = summary();
	const client = (async () => {
		throw new Error("boom");
	}) as unknown as StructuredClient;
	const story = await storyFor(randomUUID(), p, { ...on, client });
	assert.deepEqual(story, {
		text: p.why.headline,
		source: "rules",
		action: COFFEE,
	});
});

test("storyFor falls back on a timeout, and does not cache the miss", async () => {
	const p = summary();
	const user = randomUUID();
	const slow = (() => new Promise(() => {})) as unknown as StructuredClient;
	const t0 = Date.now();
	const first = await storyFor(
		user,
		p,
		{ ...on, client: slow },
		Date.now(),
		25,
	);
	assert.ok(Date.now() - t0 < 1000);
	assert.deepEqual(first, {
		text: p.why.headline,
		source: "rules",
		action: COFFEE,
	});
	const second = await storyFor(user, p, {
		...on,
		client: saying("Coffee took most of your 5 000 Ft."),
	});
	assert.equal(second.source, "llm");
});

test("storyFor caches a good sentence for six hours", async () => {
	const p = summary();
	const user = randomUUID();
	const calls = { n: 0 };
	const client = saying("Coffee took most of your 5 000 Ft.", calls);
	const now = Date.now();
	const a = await storyFor(user, p, { ...on, client }, now);
	const b = await storyFor(user, p, { ...on, client }, now + 60_000);
	assert.deepEqual(a, b);
	assert.equal(calls.n, 1);
	await storyFor(user, p, { ...on, client }, now + 7 * 60 * 60 * 1000);
	assert.equal(calls.n, 2);
	// Another user, or a changed period, is not served from the cache.
	await storyFor(randomUUID(), p, { ...on, client }, now);
	assert.equal(calls.n, 3);
	await storyFor(
		user,
		summary([tx("2026-12-01", 3000, "coffee")]),
		{ ...on, client },
		now,
	);
	assert.equal(calls.n, 4);
});
