import assert from "node:assert/strict";
import { test } from "node:test";
import type {
	AskAbout,
	OlderPurchase,
	PurchaseContextKind,
	ReviewTodayResponse,
	TeachAsk,
} from "@moosa/shared";
import {
	answered,
	choicesOf,
	type DeckItem,
	deckCopy,
	deckItems,
	guessOf,
	inScope,
	later,
	paymentLines,
	position,
	type Ring,
	remember,
	restore,
	shownOrder,
	syncRing,
} from "../lib/deck.ts";
import { formatMoney } from "../lib/display.ts";

const TODAY = "2026-12-06";
const YESTERDAY = "2026-12-05";
const dayOf = (iso: string) => iso.slice(0, 10);
const ft = (amount: string) => ({ amount, currency: "HUF" }) as const;

const ask = (id: string, extra: Partial<AskAbout> = {}): AskAbout =>
	({
		transactionId: id,
		merchant: `shop ${id}`,
		amount: ft("1000"),
		reason: "off_goal",
		...extra,
	}) as AskAbout;

const review = (
	yesterday: AskAbout[],
	today: AskAbout[],
): ReviewTodayResponse =>
	({
		days: [
			{ date: YESTERDAY, askAbout: yesterday },
			{ date: TODAY, askAbout: today },
		],
	}) as unknown as ReviewTodayResponse;

const who = (
	key: string,
	lastAt: string,
	extra: Partial<TeachAsk> = {},
): TeachAsk =>
	({
		key,
		direction: "out",
		name: key,
		count: 1,
		total: ft("2000"),
		lastAt,
		guess: null,
		subject: "shop",
		options: [{ id: "coffee", label: "Coffee" }],
		more: [{ id: "bars", label: "Bars" }],
		saved: null,
		hint: null,
		...extra,
	}) as TeachAsk;

const older = (id: string): OlderPurchase => ({
	transactionId: id,
	merchant: `old ${id}`,
	amount: ft("3000"),
	date: "2026-10-01",
	time: null,
	occurredAt: "2026-10-01T10:00:00Z",
	category: null,
	reason: null,
});

const ids = (items: DeckItem[]) => items.map((i) => i.id);

const choices: { kind: PurchaseContextKind; label: string }[] = [
	{ kind: "rough_day" as PurchaseContextKind, label: "Rough day" },
	{ kind: "treat" as PurchaseContextKind, label: "A treat" },
];

test("deckItems: day items first, then recent who, other who, older", () => {
	const items = deckItems({
		review: review([ask("y1")], [ask("t1")]),
		today: TODAY,
		yesterday: YESTERDAY,
		asks: [
			who("far", "2026-11-01T10:00:00Z"),
			who("near", "2026-12-06T08:00:00Z"),
		],
		older: [older("o1")],
		dayOf,
	});
	assert.deepEqual(ids(items), [
		"day|y1",
		"day|t1",
		"who|out|near",
		"who|out|far",
		"older|o1",
	]);
	assert.equal(items[0]?.kind === "day" && items[0].day, "Yesterday");
	assert.equal(items[1]?.kind === "day" && items[1].day, "Today");
});

test("deckItems: a transaction id shows once", () => {
	const items = deckItems({
		review: review([ask("a")], [ask("a"), ask("b")]),
		today: TODAY,
		yesterday: YESTERDAY,
		asks: [],
		older: [older("b"), older("c")],
		dayOf,
	});
	assert.deepEqual(ids(items), ["day|a", "day|b", "older|c"]);
});

test("deckItems: no review is fine; a merged ask is recent if any payment is", () => {
	const merged = who("m", "2026-11-01T10:00:00Z", {
		payments: [
			{ occurredAt: "2026-12-05T20:00:00Z", amount: ft("1") },
			{ occurredAt: "2026-11-01T10:00:00Z", amount: ft("1") },
		],
	});
	const items = deckItems({
		review: undefined,
		today: TODAY,
		yesterday: YESTERDAY,
		asks: [who("far", "2026-11-02T10:00:00Z"), merged],
		older: [],
		dayOf,
	});
	assert.deepEqual(ids(items), ["who|out|m", "who|out|far"]);
});

test("inScope: today keeps day items and recent who; all keeps everything", () => {
	const items = deckItems({
		review: review([ask("y1")], []),
		today: TODAY,
		yesterday: YESTERDAY,
		asks: [
			who("near", "2026-12-06T08:00:00Z"),
			who("far", "2026-11-01T10:00:00Z"),
		],
		older: [older("o1")],
		dayOf,
	});
	assert.deepEqual(ids(inScope(items, "today")), ["day|y1", "who|out|near"]);
	assert.equal(inScope(items, "all").length, 4);
});

test("syncRing: keeps order, appends new, drops gone", () => {
	const ring: Ring = { ids: ["a", "b", "c"], cursor: 0 };
	const next = syncRing(ring, ["c", "a", "d", "b"], new Set(["b"]));
	assert.deepEqual(next.ids, ["a", "c", "d"]);
	assert.equal(next.cursor, 0);
});

test("syncRing: drops ids the server no longer sends", () => {
	const ring: Ring = { ids: ["a", "b", "c"], cursor: 0 };
	assert.deepEqual(syncRing(ring, ["a", "c"], new Set()).ids, ["a", "c"]);
});

test("syncRing: the top card stays even when fresh data drops it", () => {
	const ring: Ring = { ids: ["a", "b", "c"], cursor: 1 };
	const next = syncRing(ring, ["a", "c", "d"], new Set());
	assert.deepEqual(next.ids, ["a", "b", "c", "d"]);
	assert.equal(next.ids[next.cursor], "b");
});

test("syncRing: the cursor follows the top card as others drop", () => {
	const ring: Ring = { ids: ["a", "b", "c"], cursor: 2 };
	const next = syncRing(ring, ["c"], new Set(["a", "b"]));
	assert.deepEqual(next, { ids: ["c"], cursor: 0 });
	assert.deepEqual(syncRing(EMPTY(), ["x", "y"], new Set()), {
		ids: ["x", "y"],
		cursor: 0,
	});
});

function EMPTY(): Ring {
	return { ids: [], cursor: 0 };
}

test("later wraps round; answered removes the top; empty rings stay put", () => {
	let ring: Ring = { ids: ["a", "b", "c"], cursor: 1 };
	ring = later(ring);
	assert.equal(ring.cursor, 2);
	ring = later(ring);
	assert.equal(ring.cursor, 0);
	assert.deepEqual(later(EMPTY()), EMPTY());

	assert.deepEqual(answered({ ids: ["a", "b", "c"], cursor: 1 }), {
		ids: ["a", "c"],
		cursor: 1,
	});
	// The last card answered: the cursor wraps to the start.
	assert.deepEqual(answered({ ids: ["a", "b", "c"], cursor: 2 }), {
		ids: ["a", "b"],
		cursor: 0,
	});
	assert.deepEqual(answered({ ids: ["a"], cursor: 0 }), EMPTY());
	assert.deepEqual(answered(EMPTY()), EMPTY());
});

test("restore puts the card back on top", () => {
	const ring = answered({ ids: ["a", "b", "c"], cursor: 1 });
	const back = restore(ring, "b");
	assert.equal(back.ids[back.cursor], "b");
	assert.deepEqual([...back.ids].sort(), ["a", "b", "c"]);
	const fromEmpty = restore(EMPTY(), "z");
	assert.deepEqual(fromEmpty, { ids: ["z"], cursor: 0 });
});

test("shownOrder starts at the top card and wraps; position counts from 1", () => {
	const ring: Ring = { ids: ["a", "b", "c", "d"], cursor: 2 };
	assert.deepEqual(shownOrder(ring), ["c", "d", "a", "b"]);
	assert.deepEqual(position(ring), { at: 3, of: 4 });
	assert.equal(position(EMPTY()), null);
	const seven: Ring = { ids: ["1", "2", "3", "4", "5", "6", "7"], cursor: 1 };
	const p = position(seven);
	assert.ok(p);
	assert.equal(deckCopy.step(p.at, p.of), "2 of 7");
});

const dayItem = (suggest?: PurchaseContextKind): DeckItem => ({
	kind: "day",
	id: "day|x",
	day: "Today",
	date: TODAY,
	ask: ask("x", suggest ? { suggest } : {}),
});

test("day items: the suggested answer comes first and is the guess", () => {
	const item = dayItem("treat" as PurchaseContextKind);
	assert.deepEqual(guessOf(item, choices), { id: "treat", label: "A treat" });
	const { shown, more } = choicesOf(item, choices);
	assert.deepEqual(
		shown.map((c) => c.id),
		["treat", "rough_day"],
	);
	assert.deepEqual(more, []);
});

test("day items without a suggestion keep the order and have no guess", () => {
	const item = dayItem();
	assert.equal(guessOf(item, choices), null);
	assert.deepEqual(
		choicesOf(item, choices).shown.map((c) => c.id),
		["rough_day", "treat"],
	);
	// A suggestion the choices don't offer is no guess.
	assert.equal(guessOf(dayItem("other" as PurchaseContextKind), choices), null);
});

test("who items use their own options, more and guess", () => {
	const item: DeckItem = {
		kind: "who",
		id: "who|out|k",
		recent: false,
		ask: who("k", "2026-11-01T10:00:00Z", {
			guess: { id: "bars", reason: "From the shop's name" },
		}),
	};
	const { shown, more } = choicesOf(item, choices);
	assert.deepEqual(
		shown.map((c) => c.id),
		["coffee"],
	);
	assert.deepEqual(
		more.map((c) => c.id),
		["bars"],
	);
	// The guess is found among options and more, with its label.
	assert.deepEqual(guessOf(item, choices), { id: "bars", label: "Bars" });
	// A guess that matches no option is no guess.
	const odd: DeckItem = {
		...item,
		ask: { ...item.ask, guess: { id: "nope", reason: "x" } },
	};
	assert.equal(guessOf(odd, choices), null);
});

test("older purchases have no guess and offer every choice", () => {
	const item: DeckItem = { kind: "older", id: "older|o", purchase: older("o") };
	assert.equal(guessOf(item, choices), null);
	assert.deepEqual(
		choicesOf(item, choices).shown.map((c) => c.id),
		["rough_day", "treat"],
	);
});

test("paymentLines: only merged who cards, in the order given", () => {
	const payments = [
		{ occurredAt: "2026-12-05T12:00:00Z", amount: ft("1500") },
		{ occurredAt: "2026-12-01T12:00:00Z", amount: ft("2500") },
	];
	const merged: DeckItem = {
		kind: "who",
		id: "w",
		recent: true,
		ask: who("m", "2026-12-05T12:00:00Z", { payments }),
	};
	const lines = paymentLines(merged);
	assert.equal(lines.length, 2);
	assert.deepEqual(
		lines.map((l) => l.amount),
		[formatMoney(ft("1500")), formatMoney(ft("2500"))],
	);
	assert.equal(new Set(lines.map((l) => l.id)).size, 2);

	const single: DeckItem = {
		...merged,
		ask: { ...merged.ask, payments: payments.slice(0, 1) },
	};
	assert.deepEqual(paymentLines(single), []);
	assert.deepEqual(
		paymentLines({ ...merged, ask: who("n", "2026-12-05T12:00:00Z") }),
		[],
	);
	assert.deepEqual(paymentLines(dayItem()), []);
	assert.deepEqual(
		paymentLines({ kind: "older", id: "o", purchase: older("o") }),
		[],
	);
});

test("deckCopy.todayRow and entry: singular and plural", () => {
	assert.equal(deckCopy.todayRow(1), "1 quick one before your score settles");
	assert.equal(deckCopy.todayRow(3), "3 quick ones before your score settles");
	assert.equal(deckCopy.entry(1), "Moosa has 1 question");
	assert.equal(deckCopy.entry(4), "Moosa has 4 questions");
});

test("remember: the open card keeps its copy through a refetch (#317)", () => {
	const card = (total: string): DeckItem => ({
		kind: "who",
		id: "who|out|p",
		ask: who("p", "2026-11-29T09:40:00Z", { total: ft(total) }),
		recent: false,
	});
	const whole = card("2702");
	const shrunk = card("2701");
	const known = new Map<string, DeckItem>();
	remember(known, [whole], null);
	remember(known, [shrunk], whole.id);
	assert.equal(known.get(whole.id), whole, "the open card is not replaced");
	remember(known, [shrunk], null);
	assert.equal(known.get(whole.id), shrunk, "once closed, fresh data wins");
	const fresh: DeckItem = { ...shrunk, id: "who|out|q" };
	remember(known, [fresh], fresh.id);
	assert.equal(known.get(fresh.id), fresh, "an unseen open card is stored");
});
