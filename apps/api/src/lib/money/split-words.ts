// "The first was a ride, the 1 Ft ones were just testing" (#317): the user's
// own words about several payments to one person, split across them by the
// decision model and shown back before anything is saved.
// Privacy (#199): the person's name never reaches the model. It sees only
// each payment's place, date and amount, and the words with the name
// replaced by "them".
import { and, db, eq, inArray, transactions } from "@moosa/db";
import type { SortChoice } from "@moosa/shared";
import { looksLikePerson } from "../categorise/names";
import { type Answer, decide } from "../decide";
import { fold } from "../import/normalise";
import { localDay } from "../import/values";
import { aiUsesPurchaseDetails } from "../settings";
import { choicesOf } from "./to-sort";

/** Below this the model's pick for a payment is left for the user. */
export const SPLIT_MIN = 0.45;
const UNCLEAR = "unclear";

/**
 * The words with every part of the name as "them", whatever its accents or
 * case ("Márton", "marton"). Whole words only.
 */
export function maskName(words: string, name: string): string {
	const parts = new Set(
		name
			.split(/[^\p{L}\p{N}]+/u)
			.filter((p) => p.length >= 2 && !/^\d+$/.test(p))
			.map(fold),
	);
	if (parts.size === 0) return words;
	return words.replace(/[\p{L}\p{N}]+/gu, (word) =>
		parts.has(fold(word)) ? "them" : word,
	);
}

const ordinal = (n: number) =>
	["first", "second", "third", "fourth", "fifth", "sixth"][n] ??
	`number ${n + 1}`;

export type SplitPayment = {
	id: string;
	day: string;
	amount: string;
	currency: string;
};

/** What the model sees: oldest first, by place, date and amount only. */
export function splitState(payments: SplitPayment[], words: string) {
	return {
		question:
			"The user paid one person several times and described the payments in their own words. For each payment, which answer do the words give it?",
		words,
		payments: payments.map((p, i) => ({
			payment: `p${i + 1}`,
			order: `${ordinal(i)} (oldest first)`,
			date: p.day,
			amount: `${Math.abs(Number(p.amount))} ${p.currency}`,
		})),
	};
}

/** The model's answers back onto the payments; unsure ones stay open. */
export function readSplit(
	payments: SplitPayment[],
	answers: Record<string, Answer | undefined>,
	choices: SortChoice[],
): { id: string; choice: SortChoice | null }[] {
	return payments.map((p, i) => {
		const a = answers[`p${i + 1}`];
		const pick =
			a?.type === "choice" && a.choice !== UNCLEAR && a.confidence >= SPLIT_MIN
				? choices.find((c) => c.id === a.choice)
				: undefined;
		return { id: p.id, choice: pick ?? null };
	});
}

export async function splitWords(
	userId: string,
	ids: string[],
	words: string,
	deps: {
		decide?: typeof decide;
		aiOn?: (userId: string) => Promise<boolean>;
	} = {},
): Promise<{
	ai: boolean;
	lines: { id: string; choice: SortChoice | null }[];
} | null> {
	const rows = await db
		.select({
			id: transactions.id,
			amount: transactions.amount,
			currency: transactions.currency,
			merchantName: transactions.merchantName,
			merchantRaw: transactions.merchantRaw,
			occurredAt: transactions.occurredAt,
		})
		.from(transactions)
		.where(and(eq(transactions.userId, userId), inArray(transactions.id, ids)));
	if (rows.length !== new Set(ids).size) return null;
	rows.sort((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime());
	const name = rows[0]?.merchantName ?? rows[0]?.merchantRaw ?? "";
	const person = looksLikePerson(name);
	const choices = choicesOf(person, null);
	const payments: SplitPayment[] = rows.map((r) => ({
		id: r.id,
		day: localDay(r.occurredAt),
		amount: r.amount,
		currency: r.currency,
	}));
	const none = {
		ai: false,
		lines: payments.map((p) => ({ id: p.id, choice: null })),
	};
	if (!(await (deps.aiOn ?? aiUsesPurchaseDetails)(userId))) return none;
	const masked = rows.reduce(
		(w, r) => maskName(maskName(w, r.merchantRaw), r.merchantName ?? ""),
		words,
	);
	const criteria = {
		...Object.fromEntries(choices.map((c) => [c.id, c.label])),
		[UNCLEAR]: "The words don't say",
	};
	const miss: Answer = {
		type: "choice",
		choice: "",
		confidence: 0,
		probabilities: {},
	};
	const questions = Object.fromEntries(
		payments.map((_, i) => [
			`p${i + 1}`,
			{
				type: "choice" as const,
				criteria,
				instructions: `Payment p${i + 1}: pick what the user's words say about it.`,
			},
		]),
	);
	const fallback = Object.fromEntries(
		payments.map((_, i) => [`p${i + 1}`, miss]),
	);
	const answers = await (deps.decide ?? decide)({
		state: splitState(payments, masked),
		questions,
		fallback: fallback as never,
	}).catch(() => fallback);
	const lines = readSplit(payments, answers as Record<string, Answer>, choices);
	return { ai: lines.some((l) => l.choice !== null), lines };
}
