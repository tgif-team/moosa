import type { CreateGoal } from "@moosa/shared";
import { shiftDate } from "../week";

// Pure helpers for the goal step: chips to words, editing the drafted goal
// cards, and checking them before they are kept.

/** The ticket's chips (issue #12, screen 2). "Something else" opens the text. */
export const GOAL_CHIPS = [
	"Stop running out before month end",
	"Save for something",
	"Spend less on impulse",
	"Understand where it goes",
	"Pay something off",
	"Something else",
] as const;

export const SOMETHING_ELSE = "Something else";

export const MAX_GOAL_CARDS = 3;

/** What goes to POST /api/goals/draft: the chips as sentences, then the words. */
export function goalPrompt(chips: readonly string[], text: string): string {
	const picked = chips.filter((c) => c !== SOMETHING_ELSE).map((c) => `${c}.`);
	const words = text.trim();
	return [...picked, words].filter(Boolean).join(" ").slice(0, 1000);
}

export function canDraft(chips: readonly string[], text: string): boolean {
	return goalPrompt(chips, text).length > 0;
}

/** Digits only, no leading zeros: what an amount field keeps. */
export function amountDigits(input: string): string {
	return input.replace(/\D/g, "").replace(/^0+/, "").slice(0, 9);
}

/** "12000" to "12 000" (non-breaking space), for the amount field. */
export function groupDigits(digits: string): string {
	return digits.replace(/\B(?=(\d{3})+(?!\d))/g, " ");
}

/** The whole-unit part of a decimal amount string ("12000.50" to "12000"). */
export function wholeAmount(amount: string): string {
	return amountDigits(amount.split(".")[0] ?? "");
}

/** Today on the device as YYYY-MM-DD (local, never shifted by UTC). */
export function isoToday(now = new Date()): string {
	const y = now.getFullYear();
	const m = String(now.getMonth() + 1).padStart(2, "0");
	const d = String(now.getDate()).padStart(2, "0");
	return `${y}-${m}-${d}`;
}

/** Adds whole months to a YYYY-MM-DD date, clamping to the month's last day. */
export function addMonths(iso: string, months: number): string {
	const [y, m, d] = iso.split("-").map(Number) as [number, number, number];
	const total = y * 12 + (m - 1) + months;
	const year = Math.floor(total / 12);
	const month = (total % 12) + 1;
	const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
	const day = Math.min(d, last);
	return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export const DEADLINES = [
	{ label: "3 months", months: 3 },
	{ label: "6 months", months: 6 },
	{ label: "1 year", months: 12 },
	{ label: "2 years", months: 24 },
] as const;

export function withRhythm(
	card: CreateGoal,
	every: "week" | "month" | null,
	today: string,
): CreateGoal {
	if (card.type !== "save_toward") return card;
	if (!every) return { ...card, every: undefined, until: undefined };
	return {
		...card,
		every,
		by: every === "week" ? shiftDate(today, 7) : addMonths(today, 1),
	};
}

export const PERIODS = [
	{ key: "day", label: "Day" },
	{ key: "week", label: "Week" },
	{ key: "month", label: "Month" },
] as const;

/** An empty card for setting a goal up by hand (when drafting fails). */
export function blankCard(
	type: CreateGoal["type"],
	words: string,
	today: string,
): CreateGoal {
	const originalWords = words.trim();
	switch (type) {
		case "limit":
			return {
				type,
				originalWords,
				subject: "",
				cap: { amount: "", currency: "HUF" },
				period: "week",
			};
		case "swap":
			return { type, originalWords, situation: "", avoid: "", prefer: "" };
		case "save_toward":
			return {
				type,
				originalWords,
				target: { amount: "", currency: "HUF" },
				by: addMonths(today, 6),
			};
	}
}

export const MANUAL_TYPES: { type: CreateGoal["type"]; label: string }[] = [
	{ type: "limit", label: "A spending limit" },
	{ type: "swap", label: "A swap" },
	{ type: "save_toward", label: "Saving toward something" },
];

/** Field name to a short, friendly message. Empty when the card is fine. */
export type CardErrors = Partial<Record<string, string>>;

const positive = (amount: string) => Number(wholeAmount(amount)) > 0;

export function cardErrors(card: CreateGoal, today: string): CardErrors {
	const e: CardErrors = {};
	if (!card.originalWords.trim())
		e.originalWords = "Give this goal a short title.";
	switch (card.type) {
		case "limit":
			if (!card.subject.trim()) e.subject = "What is the limit for?";
			if (!positive(card.cap.amount)) e.amount = "Add an amount.";
			break;
		case "swap":
			if (!card.situation.trim()) e.situation = "When does this happen?";
			if (!card.avoid.trim()) e.avoid = "What would you swap out?";
			if (!card.prefer.trim()) e.prefer = "What would you pick instead?";
			break;
		case "save_toward":
			if (!positive(card.target.amount)) e.amount = "Add an amount.";
			if (!card.every && card.by <= today) e.by = "Pick a date in the future.";
			break;
	}
	return e;
}

export function isCardValid(card: CreateGoal, today: string): boolean {
	return Object.keys(cardErrors(card, today)).length === 0;
}

/** A card ready to save: trimmed text and whole-unit amounts. */
export function cleanCard(card: CreateGoal): CreateGoal {
	const originalWords = card.originalWords.trim();
	switch (card.type) {
		case "limit":
			return {
				...card,
				originalWords,
				subject: card.subject.trim(),
				cap: { ...card.cap, amount: wholeAmount(card.cap.amount) },
			};
		case "swap":
			return {
				...card,
				originalWords,
				situation: card.situation.trim(),
				avoid: card.avoid.trim(),
				prefer: card.prefer.trim(),
			};
		case "save_toward":
			return {
				...card,
				originalWords,
				target: { ...card.target, amount: wholeAmount(card.target.amount) },
			};
	}
}
