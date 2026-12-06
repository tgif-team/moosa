import type { CreateGoal } from "@moosa/shared";
import { shiftDate } from "../week";

// Pure helpers for the goal step: chips to goals, and editing and checking
// goal cards.

/** The goal chips: four, framed as what the user wants. Several can be picked. */
export const GOAL_CHIPS = [
	"Money left at month end",
	"Save for something",
	"Fewer buys I regret",
	"See where it goes",
] as const;

/** Adds the chip when it is not picked, removes it when it is; chip order. */
export function pickChip(chips: readonly string[], chip: string): string[] {
	const next = chips.includes(chip)
		? chips.filter((c) => c !== chip)
		: [...chips, chip];
	return GOAL_CHIPS.filter((c) => next.includes(c));
}

/** Known chips only, each once, in chip order: what a stored value shrinks to. */
export function knownChips(chips: readonly unknown[]): string[] {
	return GOAL_CHIPS.filter((c) => chips.includes(c));
}

export const MAX_GOAL_CARDS = 3;

/**
 * The last day of today's month, or of the next month when today already is
 * the last day.
 */
export function monthEnd(today: string): string {
	const [y, m, d] = today.split("-").map(Number) as [number, number, number];
	const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
	const month = d >= last ? addMonths(today, 1) : today;
	const [year, mon] = month.split("-").map(Number) as [number, number];
	const end = new Date(Date.UTC(year, mon, 0)).getUTCDate();
	return `${year}-${String(mon).padStart(2, "0")}-${String(end).padStart(2, "0")}`;
}

/**
 * One goal per picked chip, in chip order, with a starting amount in HUF
 * that Moosa picks (a chip never asks a question). "See where it goes" is
 * left out when "Fewer buys I regret" is picked: two shopping limits overlap.
 */
export function chipGoals(
	chips: readonly string[],
	today: string,
): CreateGoal[] {
	const huf = (amount: string) => ({ amount, currency: "HUF" });
	const goals: CreateGoal[] = [];
	for (const chip of GOAL_CHIPS) {
		if (!chips.includes(chip)) continue;
		switch (chip) {
			case "Money left at month end":
				goals.push({
					type: "save_toward",
					originalWords: chip,
					target: huf("20000"),
					by: monthEnd(today),
				});
				break;
			case "Save for something":
				goals.push({
					type: "save_toward",
					originalWords: chip,
					target: huf("100000"),
					by: addMonths(today, 6),
				});
				break;
			case "Fewer buys I regret":
				goals.push({
					type: "limit",
					originalWords: chip,
					subject: "shopping",
					cap: huf("15000"),
					period: "week",
				});
				break;
			case "See where it goes":
				if (chips.includes("Fewer buys I regret")) break;
				goals.push({
					type: "limit",
					originalWords: chip,
					subject: "shopping",
					cap: huf("60000"),
					period: "month",
				});
				break;
		}
	}
	return goals;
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

/** Your own goal chips: up to three, each short. */
export const GOAL_OWN_LIMITS = {
	maxLength: 120,
	maxChips: MAX_GOAL_CARDS,
	fullMessage: `You can add up to ${MAX_GOAL_CARDS} of your own. Take one off first.`,
};

/** Your own chips as stored in goalText: one per line. */
export function ownGoalText(own: readonly string[]): string {
	return own.join("\n");
}

/** The stored goalText back into your own chips: trimmed, blanks dropped. */
export function ownGoalChips(goalText: string): string[] {
	return goalText
		.split("\n")
		.map((line) => line.trim())
		.filter(Boolean);
}

/**
 * When drafting makes nothing of your own chips (it asks a question, or the
 * call fails), each chip still becomes a goal in your words: saving toward
 * it, with the amount and date Moosa picks for "Save for something".
 */
export function ownChipGoals(
	own: readonly string[],
	today: string,
): CreateGoal[] {
	return own.map((words) => ({
		type: "save_toward",
		originalWords: words,
		target: { amount: "100000", currency: "HUF" },
		by: addMonths(today, 6),
	}));
}

/** What goes to goal drafting: your own chips as sentences, in order. */
export function ownGoalWords(own: readonly string[]): string {
	return own.join(". ");
}
