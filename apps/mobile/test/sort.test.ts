import assert from "node:assert/strict";
import { test } from "node:test";
import type { History, ToSortItem } from "@moosa/shared";
import { formatMoney } from "../lib/display";
import {
	everyLineAnswered,
	firstName,
	groupLine,
	historyLines,
	inTile,
	lineChoices,
	monthBars,
	nextOpen,
	shownChoices,
	sortCopy,
	stateLine,
	tileBadges,
	whyLine,
} from "../lib/sort-core";

const item = (over: Partial<ToSortItem>): ToSortItem => ({
	id: "00000000-0000-4000-8000-000000000001",
	title: "Kis Pek Bt",
	money: { amount: "1890.00", currency: "HUF" },
	date: "2026-12-03",
	time: "08:30",
	category: null,
	why: "unsorted",
	person: false,
	suggestion: null,
	choices: [],
	group: null,
	logo: null,
	initials: "KP",
	key: "kispekbt",
	...over,
});

test("badges: Other counts no category and Other; people sit in no tile", () => {
	const items = [
		item({}),
		item({ category: "other" }),
		item({ category: "shopping", why: "guess" }),
		item({ category: "transfer", why: "person", person: true }),
	];
	const b = tileBadges(items);
	assert.equal(b.get("other"), 2);
	assert.equal(b.get("shopping"), 1);
	assert.equal(b.has("transfer"), false);
	assert.equal(inTile(items, "other").length, 2);
});

test("card words: count, total and people", () => {
	assert.equal(sortCopy.cardTitle(7), "7 to sort");
	assert.equal(
		sortCopy.cardLine({ amount: "128000.00", currency: "HUF" }, 3),
		`${formatMoney({ amount: "128000.00", currency: "HUF" })} · 3 to people`,
	);
	assert.equal(sortCopy.progress(3, 7), "3 of 7 sorted");
});

test("scope offer: people by first word, shops by name", () => {
	assert.equal(
		sortCopy.scope({ title: "Brendon Balogh", person: true }),
		"Same for all payments to Brendon?",
	);
	assert.equal(
		sortCopy.scope({ title: "Mol", person: false }),
		"Always for Mol?",
	);
	assert.equal(firstName("X"), "X");
});

test("why line and chips shown", () => {
	assert.equal(whyLine(item({ why: "person" })), "Paid to a person");
	assert.equal(
		whyLine(
			item({ suggestion: { category: "transport", why: "From the name" } }),
		),
		"From the name",
	);
	const c = [1, 2, 3, 4, 5, 6].map((n) => ({ id: `c${n}`, label: `C${n}` }));
	assert.equal(shownChoices(c, false).length, 4);
	assert.equal(shownChoices(c, true).length, 6);
});

test("state line says how sure it is", () => {
	const base = { guessed: false, person: false, label: "Transport" };
	assert.match(
		stateLine({ ...base, category: null, own: false }),
		/Not sorted/,
	);
	assert.match(
		stateLine({ ...base, category: "transport", own: true }),
		/You said/,
	);
	assert.match(
		stateLine({ ...base, category: "transport", own: false, guessed: true }),
		/Moosa's guess/,
	);
	assert.match(
		stateLine({ ...base, category: "transfer", own: false, person: true }),
		/Not sorted/,
	);
});

test("group line", () => {
	assert.equal(
		groupLine({ count: 3, totals: [{ amount: "259418.00", currency: "HUF" }] }),
		`3 payments, ${formatMoney({ amount: "259418.00", currency: "HUF" })}`,
	);
	assert.equal(groupLine({ count: 0, totals: [] }), "No payments yet");
});

test("history: lines both ways for a person, bars scaled", () => {
	const m = (amount: string) => ({ amount, currency: "HUF" });
	const h: History = {
		key: "apa",
		name: "Apa",
		person: true,
		out: { total: m("8000.00"), count: 2, usual: m("4000.00") },
		in: { total: m("20000.00"), count: 1, usual: m("20000.00") },
		first: null,
		months: [
			{ month: "2026-11", out: m("5000.00"), in: m("0.00") },
			{ month: "2026-12", out: m("3000.00"), in: m("20000.00") },
		],
		rows: [],
	};
	const lines = historyLines(h);
	assert.match(lines[0] ?? "", /^You paid 2 times/);
	assert.match(lines[1] ?? "", /^They sent once/);
	const bars = monthBars(h);
	assert.equal(bars[1]?.in, 1);
	assert.equal(bars[0]?.out, 0.25);
	assert.equal(bars[1]?.label, "D");
});

test("each payment: choices, the next open one, and done", () => {
	const choices = lineChoices(
		[
			{ id: "entertainment", label: "Going out or a trip" },
			{ id: "goal:1", label: "Toward x" },
			{ id: "dont_remember", label: "Don't remember" },
		],
		true,
	);
	assert.deepEqual(
		choices.map((c) => c.id),
		["entertainment", "testing"],
	);
	const answers = new Map([["a", 1]]);
	assert.equal(nextOpen(["a", "b", "c"], answers, "a"), "b");
	assert.equal(
		nextOpen(
			["a", "b", "c"],
			new Map([
				["b", 1],
				["c", 1],
			]),
			"c",
		),
		"a",
	);
	assert.equal(everyLineAnswered(["a", "b"], answers), false);
	assert.equal(everyLineAnswered(["a"], answers), true);
});
