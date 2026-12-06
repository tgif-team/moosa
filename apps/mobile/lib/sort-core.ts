// Sorting your spending (#317): the words and small rules behind the to-sort
// card, the one-tap rows and the "What was it?" card. No React here, so the
// tests can run it.
import {
	CATEGORY_LABELS,
	type History,
	type Money,
	type PaymentGroup,
	type SortChoice,
	type ToSortItem,
} from "@moosa/shared";
import { formatMoney } from "./display";

/** How long the "Filed as …" receipt and its Undo stay. */
export const RECEIPT_MS = 4000;
/** Answers on a row before "More". */
export const CHIPS_SHOWN = 4;
/** History rows before "Show all". */
export const HISTORY_SHOWN = 6;
/** The id of "Just testing" (a person payment that wasn't spending). */
export const TESTING = "testing";

/** Every category, behind "More…", in the order people think of them. */
export const ALL_CATEGORIES: readonly SortChoice[] = [
	"groceries",
	"restaurant",
	"fast_food",
	"delivery",
	"coffee",
	"canteen",
	"bars",
	"transport",
	"shopping",
	"entertainment",
	"fitness",
	"health",
	"subscription",
	"rent",
	"utilities",
	"phone",
	"gift",
	"saved",
	"transfer",
	"other",
].map((id) => ({ id, label: CATEGORY_LABELS[id] ?? id }));

/**
 * The tile a waiting payment counts in now: "other" for none. A payment to a
 * person filed as "Not spending" sits in no tile until it is answered.
 */
export const tileOf = (item: Pick<ToSortItem, "category" | "why">) =>
	item.why === "person" && item.category === "transfer"
		? null
		: (item.category ?? "other");

/** Waiting payments per tile; payments to people sit in no tile yet. */
export function tileBadges(items: readonly ToSortItem[]): Map<string, number> {
	const out = new Map<string, number>();
	for (const i of items) {
		const tile = tileOf(i);
		if (tile) out.set(tile, (out.get(tile) ?? 0) + 1);
	}
	return out;
}

/** The ones a tile lists first: the waiting payments that count in it. */
export const inTile = (items: readonly ToSortItem[], tile: string) =>
	items.filter((i) => tileOf(i) === tile);

export const sortCopy = {
	cardTitle: (n: number) => (n === 1 ? "1 payment to sort" : `${n} to sort`),
	cardLine: (total: Money | null, people: number) =>
		[
			total ? formatMoney(total) : null,
			people === 1
				? "1 to a person"
				: people > 1
					? `${people} to people`
					: null,
		]
			.filter(Boolean)
			.join(" · "),
	cardAction: "Sort now",
	cardHint: "One tap each. Moosa learns what your spending means.",
	progress: (done: number, all: number) => `${done} of ${all} sorted`,
	allDone: "All sorted",
	allDoneLine: "Moosa knows where every payment went.",
	badge: (n: number) => `${n} to sort`,
	tileEmptied: (label: string) => `All sorted. Nothing left in ${label}.`,
	section: "To sort",
	sorted: "Sorted",
	filed: (label: string) => `Filed as ${label}`,
	undo: "Undo",
	more: "More…",
	failed: "That didn't save. Try again?",
	whyPerson: "Paid to a person",
	whyGuess: "Moosa's guess",
	whyUnsorted: "Not sorted yet",
	/** "Same for all payments to Brendon?" / "Always for Mol?" */
	scope: (item: { title: string; person: boolean }) =>
		item.person
			? `Same for all payments to ${firstName(item.title)}?`
			: `Always for ${item.title}?`,
	scopeDone: (item: { title: string; person: boolean }) =>
		item.person
			? `Every payment to ${firstName(item.title)} too`
			: `Every payment at ${item.title} too`,
	whatTitle: "What was it?",
	noteLabel: "Note",
	notePlaceholder: "Add a note, e.g. who it was with",
	saved: "Saved",
	saving: "Saving…",
	tripAdd: "Add to a trip or event",
	tripTitle: "Trip or event",
	tripNew: "New trip or event",
	tripNewPlaceholder: "Name it, e.g. Skiing in Jasná",
	tripRemove: "Not part of a trip",
	historyTitle: (person: boolean) =>
		person ? "Everything with them" : "Every time here",
	showAll: (n: number) => `Show all ${n}`,
	differentEach: "Different for each?",
	sameForAll: "Same for all",
	pickLine: "Pick a payment, then what it was",
	wordsSplit: "Moosa read it like this",
	wordsSave: "Save these",
	wordsNone:
		"Moosa couldn't tell which was which. Your words are kept as a note; tap each payment to answer it.",
} as const;

/** "Brendon" from "Balogh Brendon"? We can't know the order: the first word. */
export function firstName(name: string): string {
	const first = name.trim().split(/\s+/)[0] ?? name;
	return first.length >= 2 ? first : name;
}

/** The words for an answer id, for people or shops. */
export function answerLabel(
	id: string | null,
	choices: readonly SortChoice[] = [],
): string {
	if (!id) return "Not sorted yet";
	return (
		choices.find((c) => c.id === id)?.label ??
		(id === TESTING ? "Just testing" : (CATEGORY_LABELS[id] ?? id))
	);
}

/** Why a row waits, in a few words. */
export function whyLine(item: Pick<ToSortItem, "why" | "suggestion">): string {
	if (item.why === "person") return sortCopy.whyPerson;
	if (item.why === "guess") return sortCopy.whyGuess;
	return item.suggestion ? item.suggestion.why : sortCopy.whyUnsorted;
}

/** The chips a row shows before "More": the suggestion first. */
export function shownChoices(
	choices: readonly SortChoice[],
	open: boolean,
	/** The saved answer and Moosa's suggestion, always in sight, first. */
	lead: readonly (string | null)[] = [],
): SortChoice[] {
	const ids = lead.filter((x): x is string => x !== null);
	const front = ids.flatMap((id) => choices.filter((c) => c.id === id));
	const ordered = [
		...front,
		...choices.filter((c) => !front.some((f) => f.id === c.id)),
	];
	return open ? ordered : ordered.slice(0, Math.max(CHIPS_SHOWN, front.length));
}

/** "3 payments, 259 418 Ft"; "No payments yet" for a planned trip. */
export function groupLine(g: Pick<PaymentGroup, "count" | "totals">): string {
	if (g.count === 0) return "No payments yet";
	const total = g.totals[0];
	const n = g.count === 1 ? "1 payment" : `${g.count} payments`;
	return total ? `${n}, ${formatMoney(total)}` : n;
}

/** The detail's state line under "What was it?". */
export function stateLine(input: {
	category: string | null;
	own: boolean;
	guessed: boolean;
	person: boolean;
	label: string;
}): string {
	if (input.own) return `You said: ${input.label}`;
	if (
		input.category === null ||
		input.category === "other" ||
		(input.person && input.category === "transfer")
	)
		return "Not sorted yet. One tap files it.";
	if (input.guessed) return `Moosa's guess: ${input.label}. Tap to change.`;
	return `Sorted as ${input.label}. Tap to change.`;
}

/** The history headline: "12 payments · 48 300 Ft · usually 3 900 Ft". */
export function historyLines(h: History): string[] {
	const out: string[] = [];
	const side = (
		s: History["out"],
		verb: (n: number) => string,
	): string | null =>
		s
			? `${verb(s.count)} · ${formatMoney(s.total)} · usually ${formatMoney(s.usual)}`
			: null;
	const paid = side(h.out, (n) =>
		h.person
			? `You paid ${n === 1 ? "once" : `${n} times`}`
			: `${n === 1 ? "1 payment" : `${n} payments`}`,
	);
	const got = side(h.in, (n) =>
		h.person
			? `They sent ${n === 1 ? "once" : `${n} times`}`
			: `${n === 1 ? "1 refund" : `${n} payments in`}`,
	);
	if (paid) out.push(paid);
	if (got) out.push(got);
	return out;
}

/** Bars for the twelve months, 0..1 of the biggest month. */
export function monthBars(
	h: Pick<History, "months">,
): { month: string; out: number; in: number; label: string }[] {
	const max = Math.max(
		1,
		...h.months.map((m) => Math.max(Number(m.out.amount), Number(m.in.amount))),
	);
	const NAMES = "JFMAMJJASOND";
	return h.months.map((m) => ({
		month: m.month,
		out: Number(m.out.amount) / max,
		in: Number(m.in.amount) / max,
		label: NAMES[Number(m.month.slice(5, 7)) - 1] ?? "",
	}));
}

/**
 * The answers one payment of a "Who's this?" card can take: the card's own
 * (not goals, not "Don't remember", which only fit the person as a whole),
 * and "Just testing" for the 1 Ft tries.
 */
export function lineChoices(
	choices: readonly SortChoice[],
	person: boolean,
): SortChoice[] {
	const own = choices.filter(
		(c) => !c.id.includes(":") && c.id !== "dont_remember",
	);
	return person && !own.some((c) => c.id === TESTING)
		? [...own, { id: TESTING, label: "Just testing" }]
		: own;
}

/** The next payment without an answer after `from` (wrapping), or null. */
export function nextOpen(
	ids: readonly string[],
	answers: ReadonlyMap<string, unknown>,
	from: string | null,
): string | null {
	const start = from ? ids.indexOf(from) : -1;
	for (let k = 1; k <= ids.length; k++) {
		const id = ids[(start + k + ids.length) % ids.length];
		if (id !== undefined && !answers.has(id)) return id;
	}
	return null;
}

/**
 * A merged "Who's this?" card answered line by line: the card can leave once
 * every payment has its own answer.
 */
export const everyLineAnswered = (
	ids: readonly string[],
	answers: ReadonlyMap<string, unknown>,
) => ids.length > 0 && ids.every((id) => answers.has(id));
