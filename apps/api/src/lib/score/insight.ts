import {
	type ContributorKey,
	type GoalCheckIn,
	goalSubjectWords,
	type LearningProgress,
	type ScoreContributorDetail,
} from "@moosa/shared";
import { formatMoney } from "../money";
import { NEUTRAL } from "./constants";
import type { DayData } from "./days";

/**
 * The engine's insight (#237): one sentence on what shaped the day that
 * names the real purchases behind it, then, when there is one, "Try
 * tomorrow:" and a step built from the user's own goals or purchases.
 * Never a generic tip, never a feature the app doesn't have, never jargon:
 * with nothing specific to say, there is no step. The API may reword it
 * with the LLM (lib/review/insight.ts), from the same facts only.
 */

/** One of the reviewed day's everyday purchases, as the insight names it. */
export type NamedPurchase = {
	id: string;
	name: string;
	amount: number;
	category: string | null;
	night: boolean;
};

export type InsightDay = {
	currency: string;
	/** The day's everyday purchases (fixed costs left out), biggest first. */
	purchases: NamedPurchase[];
	checkIns: GoalCheckIn[];
};

/** Digits in a bank string are card or terminal numbers, never a name. */
export function merchantWords(t: {
	merchantName: string | null;
	merchantRaw: string;
}): string {
	if (t.merchantName?.trim()) return t.merchantName.trim();
	const words = t.merchantRaw
		.split(/\s+/)
		.filter((w) => w && !/\d/.test(w))
		.slice(0, 3)
		.join(" ");
	return words || "a purchase";
}

/** The reviewed day's purchases, biggest first, for the insight. */
export function insightDay(
	day: DayData | undefined,
	checkIns: GoalCheckIn[],
	currency: string,
): InsightDay {
	const purchases = (day?.purchases ?? [])
		.map((x) => ({
			id: x.t.id,
			name: merchantWords(x.t),
			amount: x.amount,
			category: x.category,
			night: x.night,
		}))
		.filter((x) => x.amount > 0)
		.sort((a, b) => b.amount - a.amount || a.id.localeCompare(b.id));
	return { currency, purchases, checkIns };
}

/** "Wolt", "Wolt and Lidl", "Wolt, Lidl and Spar": distinct names, at most three. */
export function namesList(names: string[]): string {
	const unique = [...new Set(names)].slice(0, 3);
	if (unique.length <= 1) return unique.join("");
	return `${unique.slice(0, -1).join(", ")} and ${unique.at(-1)}`;
}

/** A goal subject in words; "other" is the app's catch-all, never shown. */
function subjectWords(subject: string): string {
	return goalSubjectWords(subject);
}

const ranked = (contributors: ScoreContributorDetail[]) =>
	contributors
		.filter((c) => c.value !== null)
		.map((c) => ({ c, impact: ((c.value as number) - NEUTRAL) * c.weight }))
		.sort((a, b) => Math.abs(b.impact) - Math.abs(a.impact));

/** The why sentence: what moved the day most, with the names behind it. */
function whySentence(
	top: { c: ScoreContributorDetail; impact: number } | undefined,
	day: InsightDay,
): string {
	const money = (n: number) => formatMoney(n, day.currency);
	const { purchases } = day;
	if (!top || Math.abs(top.impact) < 1) {
		if (purchases.length === 0) return "A quiet day with no everyday spending.";
		if (purchases.length === 1) {
			const [only] = purchases;
			return `A quiet day: just ${only.name}, ${money(only.amount)}.`;
		}
		const total = purchases.reduce((s, x) => s + x.amount, 0);
		return `A typical day for you: ${purchases.length} purchases, ${money(total)}, mostly ${purchases[0].name}.`;
	}
	const ids = new Set(top.c.transactionIds);
	const behind = purchases.filter((x) => ids.has(x.id)).map((x) => x.name);
	// "…, and 2 more choices" counts what the names below then show.
	const reason = top.c.reason.replace(/, and \d+ more choices?$/, "");
	const names = namesList(behind.filter((n) => !reason.includes(n)));
	if (!names) return `${reason}.`;
	// A reason that already names a shop gets the others as "plus".
	return / at [^,]+\(/.test(reason)
		? `${reason}, plus ${names}.`
		: `${reason}, at ${names}.`;
}

/**
 * The step in "Try tomorrow:", with what it is about (#266), so a step the
 * user ticks can be checked against the next day: did KFC wait, did the
 * fast food stay under 3 000 Ft.
 */
export type InsightStep = {
	text: string;
	/** The part of the score the step is about. */
	contributor: ContributorKey;
} & (
	| { kind: "wait"; merchant: string }
	| { kind: "decide_before"; merchant: string; hour: number }
	| { kind: "plan_morning"; merchant: string }
	| { kind: "under"; subject: string; amount: number }
	| { kind: "day_off"; subject: string }
	| { kind: "swap"; avoid: string; prefer: string }
);

/** A limit goal's step: what today can hold and stay on pace. */
function limitStep(
	c: Extract<GoalCheckIn, { type: "limit" }>,
	currency: string,
): InsightStep | null {
	const subject = subjectWords(c.subject);
	const room = Number(c.todayRoom.amount);
	const per = { day: 1, week: 7, month: 30 }[c.period];
	const daily = Number(c.cap.amount) / per;
	// Next to nothing left: a figure like "under 3 Ft" is no step at all.
	if (room < Math.max(1, daily * 0.1))
		return c.subject === "other"
			? null
			: {
					kind: "day_off",
					subject: c.subject,
					contributor: "goals",
					text: `give ${subject} a day off.`,
				};
	return {
		kind: "under",
		subject: c.subject,
		amount: room,
		contributor: "goals",
		text: `keep ${subject} under ${formatMoney(room, currency)} and the ${c.period} stays on pace.`,
	};
}

/** A step from the user's own goals: the tightest limit, else a swap. */
function goalStep(day: InsightDay): InsightStep | null {
	const order = { over_cap: 0, over_pace: 1, on_pace: 2, under_pace: 3 };
	const limits = day.checkIns
		.filter((c) => c.type === "limit")
		.sort((a, b) => order[a.status] - order[b.status]);
	for (const c of limits) {
		const step = limitStep(c, day.currency);
		if (step) return step;
	}
	const swap = day.checkIns.find((c) => c.type === "swap");
	if (swap)
		return {
			kind: "swap",
			avoid: swap.avoid,
			prefer: swap.prefer,
			contributor: "goals",
			text: `when ${swap.avoid} comes up, go for ${swap.prefer}.`,
		};
	return null;
}

/** The step for what pulled the day down most, when it names something real. */
function pullStep(
	key: ContributorKey,
	ids: Set<string>,
	day: InsightDay,
): InsightStep | null {
	const behind = day.purchases.filter((x) => ids.has(x.id));
	const lead = behind[0];
	if (key === "goals") return goalStep(day);
	if (!lead) return null;
	if (key === "conscious_choices") {
		const night = behind.find((x) => x.night);
		return night
			? {
					kind: "decide_before",
					merchant: night.name,
					hour: 22,
					contributor: key,
					text: `if ${night.name} is on your mind, decide before 22:00.`,
				}
			: {
					kind: "plan_morning",
					merchant: lead.name,
					contributor: key,
					text: `if ${lead.name} is on the cards, plan it in the morning.`,
				};
	}
	if (key === "spending_rhythm")
		return {
			kind: "wait",
			merchant: lead.name,
			contributor: key,
			text: `let one purchase like ${lead.name} wait a day.`,
		};
	return null;
}

/** The engine's step for the day, or null when there is nothing specific to try. */
export function insightStep(
	contributors: ScoreContributorDetail[],
	day: InsightDay,
): InsightStep | null {
	const [top] = ranked(contributors);
	const down = top && top.impact <= -1;
	return (
		(down ? pullStep(top.c.key, new Set(top.c.transactionIds), day) : null) ??
		goalStep(day)
	);
}

/**
 * The deterministic insight from the breakdown and the day's purchases.
 * The step, when there is one, follows "Try tomorrow:".
 */
export function placeholderInsight(
	contributors: ScoreContributorDetail[],
	day: InsightDay,
): string {
	const [top] = ranked(contributors);
	const why = whySentence(top, day);
	const step = insightStep(contributors, day);
	return step ? `${why} Try tomorrow: ${step.text}` : why;
}

export function learningInsight(l: LearningProgress): string {
	const day = Math.min(l.daysCounted, l.daysNeeded);
	const purchasesLeft = l.purchasesNeeded - l.purchasesCounted;
	const more =
		purchasesLeft > 0
			? ` A few more purchases (${purchasesLeft}) and your first score is ready.`
			: "";
	return `Learning you, day ${day} of ${l.daysNeeded}.${more}`;
}
