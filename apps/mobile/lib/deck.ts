import type {
	AskAbout,
	Money,
	MoneyQuestion,
	OlderPurchase,
	PurchaseContextKind,
	ReviewTodayResponse,
	TeachAsk,
} from "@moosa/shared";
import { formatMoney } from "./display";

// The question deck (#265): every question Moosa has, in one swipeable
// stack. Pure, so the order, the cycling and the words are tested without a
// phone. The deck screen draws; this decides.
//
// Order: what still moves a score (yesterday's, then today's purchases),
// then "Who's this?" about payments from those two days, then the rest of
// "Who's this?" (biggest first, as the API sends them), then Moosa's
// questions about what a group of purchases means (#264, model-written),
// then older purchases Moosa would like to understand.

export type DayName = "Yesterday" | "Today";

export type DeckItem =
	| {
			kind: "day";
			id: string;
			day: DayName;
			date: string;
			ask: AskAbout;
	  }
	| { kind: "who"; id: string; ask: TeachAsk; recent: boolean }
	| { kind: "older"; id: string; purchase: OlderPurchase }
	| { kind: "meaning"; id: string; question: MoneyQuestion };

/** "today": only what affects today's or yesterday's score (Today's row). */
export type DeckScope = "all" | "today";

const isRecent = (
	ask: TeachAsk,
	dates: readonly string[],
	dayOf: (iso: string) => string,
) =>
	(ask.payments ?? [{ occurredAt: ask.lastAt }]).some((p) =>
		dates.includes(dayOf(p.occurredAt)),
	);

/** Every question, in deck order. `dayOf` turns an instant into a local date. */
export function deckItems(input: {
	review: ReviewTodayResponse | undefined;
	today: string;
	yesterday: string;
	asks: readonly TeachAsk[];
	older: readonly OlderPurchase[];
	/** #264: what a group of purchases means; optional for older callers. */
	meanings?: readonly MoneyQuestion[];
	dayOf: (iso: string) => string;
}): DeckItem[] {
	const { review, today, yesterday, asks, older, dayOf } = input;
	const items: DeckItem[] = [];
	const seen = new Set<string>();
	for (const [day, date] of [
		["Yesterday", yesterday],
		["Today", today],
	] as const) {
		const d = review?.days.find((x) => x.date === date);
		for (const ask of d?.askAbout ?? []) {
			if (seen.has(ask.transactionId)) continue;
			seen.add(ask.transactionId);
			items.push({
				kind: "day",
				id: `day|${ask.transactionId}`,
				day,
				date,
				ask,
			});
		}
	}
	const who = asks.map((ask) => ({
		kind: "who" as const,
		id: `who|${ask.direction}|${ask.key}`,
		ask,
		recent: isRecent(ask, [today, yesterday], dayOf),
	}));
	items.push(...who.filter((w) => w.recent), ...who.filter((w) => !w.recent));
	for (const question of input.meanings ?? [])
		items.push({ kind: "meaning", id: `meaning|${question.id}`, question });
	for (const purchase of older) {
		if (seen.has(purchase.transactionId)) continue;
		seen.add(purchase.transactionId);
		items.push({
			kind: "older",
			id: `older|${purchase.transactionId}`,
			purchase,
		});
	}
	return items;
}

/** Whether an item belongs on Today: it can still move a score. */
export const isForToday = (item: DeckItem) =>
	item.kind === "day" || (item.kind === "who" && item.recent);

export function inScope(
	items: readonly DeckItem[],
	scope: DeckScope,
): DeckItem[] {
	return scope === "today" ? items.filter(isForToday) : [...items];
}

// ---------------------------------------------------------------------------
// The ring: the deck's order on the phone, cycled freely. The card on top is
// `ring[cursor]`. "Later" moves the cursor on (wrapping round), an answer
// takes the card out, an undo puts it back on top. A refetch never reorders
// what is already there: new questions join at the end, answered ones the
// server no longer sends drop out, and the card on top always stays.

export type Ring = { ids: string[]; cursor: number };

export const EMPTY_RING: Ring = { ids: [], cursor: 0 };

/** The ring after fresh data: kept order, new ones at the end. */
export function syncRing(
	ring: Ring,
	fresh: readonly string[],
	gone: ReadonlySet<string>,
): Ring {
	const freshSet = new Set(fresh);
	const top = ring.ids[ring.cursor];
	const kept = ring.ids.filter(
		(id) => !gone.has(id) && (freshSet.has(id) || id === top),
	);
	const known = new Set(kept);
	const ids = [
		...kept,
		...fresh.filter((id) => !known.has(id) && !gone.has(id)),
	];
	const at = top ? ids.indexOf(top) : -1;
	return { ids, cursor: at >= 0 ? at : clamp(ring.cursor, ids.length) };
}

const clamp = (cursor: number, length: number) =>
	length === 0 ? 0 : Math.min(cursor, length - 1);

/** The top card goes to the back: the next one comes up. */
export function later(ring: Ring): Ring {
	if (ring.ids.length === 0) return ring;
	return { ...ring, cursor: (ring.cursor + 1) % ring.ids.length };
}

/**
 * Remembers every item seen, so a card stays drawable after a refetch drops
 * it. The held card (the one open for answers) keeps the copy from when it
 * opened: answering one payment of a merged card refetches, and the fresh
 * copy has fewer payments and a smaller total (#317).
 */
export function remember(
	known: Map<string, DeckItem>,
	fresh: readonly DeckItem[],
	held: string | null,
): void {
	for (const item of fresh)
		if (item.id !== held || !known.has(item.id)) known.set(item.id, item);
}

/** The top card is answered: out of the deck. */
export function answered(ring: Ring): Ring {
	if (ring.ids.length === 0) return ring;
	const ids = ring.ids.filter((_, i) => i !== ring.cursor);
	return { ids, cursor: ids.length === 0 ? 0 : ring.cursor % ids.length };
}

/** Undo: the card is back on top. */
export function restore(ring: Ring, id: string): Ring {
	const ids = ring.ids.filter((x) => x !== id);
	const cursor = clamp(ring.cursor, ids.length + 1);
	ids.splice(cursor, 0, id);
	return { ids, cursor };
}

/** The deck as drawn: the top card first, then the ones after it, wrapping. */
export function shownOrder(ring: Ring): string[] {
	return [...ring.ids.slice(ring.cursor), ...ring.ids.slice(0, ring.cursor)];
}

/** "2 of 7": where the top card is in the ring. */
export function position(ring: Ring): { at: number; of: number } | null {
	if (ring.ids.length === 0) return null;
	return { at: ring.cursor + 1, of: ring.ids.length };
}

// ---------------------------------------------------------------------------
// Words. Voice: docs/DESIGN.md, calm and short, no guilt.

export const deckCopy = {
	title: "Questions",
	step: (at: number, of: number) => `${at} of ${of}`,
	later: "Later",
	yes: (label: string) => `Yes, ${label}`,
	tapToAnswer: "Tap to answer",
	pickOne: "Pick one",
	/** The round button that accepts Moosa's guess. */
	accept: "Moosa's right",
	somethingElse: "Something else",
	wordsPlaceholder: "Or in your words",
	send: "Save",
	guess: "Moosa's guess",
	captionDay: (day: DayName) =>
		day === "Yesterday" ? "Before yesterday settles" : "Before today settles",
	captionShop: "What was this?",
	captionPerson: "Who's this?",
	captionOlder: "Looking back",
	/** #264: a question about what a group of purchases means. */
	captionMeaning: "Moosa noticed",
	fine: "That's fine",
	/** "Wolt, Bolt Food · 4 purchases". */
	meaningWhen: (names: readonly string[], count: number) =>
		`${names.join(", ")} · ${count === 1 ? "1 purchase" : `${count} purchases`}`,
	olderQuestion: "What was going on?",
	filed: (label: string) => `Filed as ${label}.`,
	filedLate: (label: string) =>
		`Filed as ${label}. That day's score stays as it was.`,
	undo: "Undo",
	saveFailed: "That didn't save. It's back on top.",
	undoFailed: "That didn't undo. Try again.",
	doneTitle: "All sorted",
	doneBody: "Moosa knows your money a little better now.",
	doneToday: "Your score is settled for now.",
	moreInMoney: (n: number) =>
		n === 1 ? "1 more question in Money" : `${n} more questions in Money`,
	close: "Done",
	empty: "Nothing to ask right now.",
	loadFailed:
		"Moosa couldn't load your questions. Check your connection and try again.",
	scoreLine: (day: DayName) => `${day}'s score`,
	/** Money's entry. */
	entry: (n: number) =>
		n === 1 ? "Moosa has 1 question" : `Moosa has ${n} questions`,
	entryBody: "Swipe through them in a few seconds.",
	/** Today's slim row. */
	todayRow: (n: number) =>
		n === 1
			? "1 quick one before your score settles"
			: `${n} quick ones before your score settles`,
	paymentsMore: (n: number) => `and ${n} more`,
} as const;

/** The question line on a card. The API's own words win when it has some. */
export function questionOf(item: DeckItem): string {
	if (item.kind === "who")
		return (
			item.ask.hint ??
			(item.ask.subject === "person"
				? deckCopy.captionPerson
				: deckCopy.captionShop)
		);
	if (item.kind === "meaning") return item.question.question;
	return deckCopy.olderQuestion;
}

export function captionOf(item: DeckItem): string {
	if (item.kind === "day") return deckCopy.captionDay(item.day);
	if (item.kind === "older") return deckCopy.captionOlder;
	if (item.kind === "meaning") return deckCopy.captionMeaning;
	return item.ask.subject === "person"
		? deckCopy.captionPerson
		: deckCopy.captionShop;
}

/** One answer button on a card. */
export type DeckChoice = { id: string; label: string };

/** The answers a card offers first, and the rest behind "Something else". */
export function choicesOf(
	item: DeckItem,
	contextChoices: readonly { kind: PurchaseContextKind; label: string }[],
): { shown: DeckChoice[]; more: DeckChoice[] } {
	if (item.kind === "who")
		return { shown: item.ask.options, more: item.ask.more };
	if (item.kind === "meaning")
		return {
			shown: [
				...(item.question.offerLabel
					? [{ id: "accept", label: item.question.offerLabel }]
					: []),
				{ id: "fine", label: deckCopy.fine },
			],
			more: [],
		};
	const all = contextChoices.map((c) => ({ id: c.kind, label: c.label }));
	const guess = guessOf(item, contextChoices);
	if (!guess) return { shown: all, more: [] };
	return {
		shown: [guess, ...all.filter((c) => c.id !== guess.id)],
		more: [],
	};
}

/** Moosa's guess, what a right swipe accepts; null when it has none. */
export function guessOf(
	item: DeckItem,
	contextChoices: readonly { kind: PurchaseContextKind; label: string }[],
): DeckChoice | null {
	if (item.kind === "who") {
		const g = item.ask.guess;
		if (!g) return null;
		const label = [...item.ask.options, ...item.ask.more].find(
			(o) => o.id === g.id,
		)?.label;
		return label ? { id: g.id, label } : null;
	}
	if (item.kind === "day" && item.ask.suggest) {
		const c = contextChoices.find((x) => x.kind === item.ask.suggest);
		return c ? { id: c.kind, label: c.label } : null;
	}
	return null;
}

/** The guess's reason, "From the shop's name"; null without one. */
export function guessWhy(item: DeckItem): string | null {
	if (item.kind === "who") return item.ask.guess?.reason ?? null;
	if (item.kind === "day") {
		if (item.ask.suggestWhy === "hard_day") return "Your day looked full";
		if (item.ask.suggestWhy === "usual") return "What you usually say";
	}
	return null;
}

export function amountOf(item: DeckItem): Money {
	if (item.kind === "who") return item.ask.total;
	if (item.kind === "day") return item.ask.amount;
	if (item.kind === "meaning") return item.question.total;
	return item.purchase.amount;
}

export function nameOf(item: DeckItem): string {
	if (item.kind === "who") return item.ask.name;
	if (item.kind === "day") return item.ask.merchant;
	if (item.kind === "meaning") return item.question.title;
	return item.purchase.merchant;
}

/** A payment inside a merged card: "Tue 3 Dec · 14:02" and its amount. */
export type PaymentLine = {
	id: string;
	when: string;
	amount: string;
	/** #317: the payment itself, so it can be answered on its own. */
	txId?: string | null;
};

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = [
	"Jan",
	"Feb",
	"Mar",
	"Apr",
	"May",
	"Jun",
	"Jul",
	"Aug",
	"Sep",
	"Oct",
	"Nov",
	"Dec",
];

/** "Tue 3 Dec · 14:02", in the phone's time zone. */
export function whenLine(iso: string): string {
	const d = new Date(iso);
	const hh = String(d.getHours()).padStart(2, "0");
	const mm = String(d.getMinutes()).padStart(2, "0");
	return `${WEEKDAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]} · ${hh}:${mm}`;
}

/** Every payment a card covers, newest first (only merged cards list them). */
export function paymentLines(item: DeckItem): PaymentLine[] {
	if (item.kind !== "who") return [];
	const list = item.ask.payments ?? [];
	if (list.length < 2) return [];
	return list.map((p, i) => ({
		id: `${p.occurredAt}|${i}`,
		txId: p.id ?? null,
		when: whenLine(p.occurredAt),
		amount: formatMoney(p.amount),
	}));
}

/** The single line under a one-payment card: when it was. */
export function singleWhen(item: DeckItem): string | null {
	if (item.kind === "older") return whenLine(item.purchase.occurredAt);
	if (item.kind === "who") {
		const list = item.ask.payments ?? [];
		if (list.length >= 2) return null;
		return whenLine(list[0]?.occurredAt ?? item.ask.lastAt);
	}
	if (item.kind === "meaning")
		return deckCopy.meaningWhen(item.question.names, item.question.count);
	return item.day;
}

/** How many payment lines a card shows before "and N more". */
export const PAYMENTS_SHOWN = 3;
