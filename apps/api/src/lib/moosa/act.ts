import {
	type CreateGoal,
	categoryWords,
	type Goal,
	type MoosaCard,
	PURCHASE_CONTEXT_LABELS,
} from "@moosa/shared";
import { MAX_GOALS } from "../goals";
import { formatMoney } from "../money";
import { categoryKey } from "../score/days";
import type { AskPack, AskRefs, AskReply } from "./ask";
import type { PackPurchase } from "./purchases";

export const ASK_WHICH_KIND =
	"Was it planned, needed, a treat, a rough day, or did you just want it?";
export const ASK_WHICH_PATTERN = "Which pattern do you mean?";
export const ASK_WHICH_GOAL = "Which goal do you mean?";
export const ASK_ONLY_GOAL =
	"That's your only goal, and Moosa needs one. I can change it instead.";
export const ASK_GOALS_FULL =
	"You already have three goals. Tell me which one this should replace, or remove one first.";

export type ActContext = {
	question: string;
	pack: AskPack;
	refs: AskRefs;
	goals: Goal[];
};
export type Acted =
	| { cards: MoosaCard[] }
	| { line: string; reason: "clarify" | "answered" | "goal" };

const dateFmt = new Intl.DateTimeFormat("en-GB", {
	timeZone: "UTC",
	day: "numeric",
	month: "long",
	year: "numeric",
});

export function goalLine(goal: CreateGoal): string {
	if (goal.type === "limit")
		return `At most ${formatMoney(Number(goal.cap.amount), goal.cap.currency)} a ${goal.period} on ${categoryWords(goal.subject)}`;
	if (goal.type === "swap")
		return `${goal.situation.charAt(0).toUpperCase()}${goal.situation.slice(1)}: ${categoryWords(goal.prefer)} instead of ${categoryWords(goal.avoid)}`;
	return `Save ${formatMoney(Number(goal.target.amount), goal.target.currency)} by ${dateFmt.format(new Date(`${goal.by}T00:00:00Z`))}`;
}

export function targetFor(draft: CreateGoal, goals: Goal[]): Goal | null {
	if (draft.type === "limit") {
		const key = categoryKey(draft.subject);
		return (
			goals.find((g) => g.type === "limit" && categoryKey(g.subject) === key) ??
			null
		);
	}
	if (draft.type === "swap") {
		const key = categoryKey(draft.avoid);
		return (
			goals.find((g) => g.type === "swap" && categoryKey(g.avoid) === key) ??
			null
		);
	}
	const saves = goals.filter((g) => g.type === "save_toward");
	return saves.length === 1 ? (saves[0] ?? null) : null;
}

export function goalCards(drafts: CreateGoal[], goals: Goal[]): Acted {
	const cards: MoosaCard[] = [];
	let adds = 0;
	for (const draft of drafts) {
		const target = targetFor(draft, goals);
		if (target)
			cards.push({
				body: "Change this goal?",
				title: goalLine(draft),
				detail: `replaces: ${goalLine(target)}`,
				confirm: "Change it",
				action: {
					type: "goal_update",
					goalId: target.id,
					goal: { ...draft, originalWords: target.originalWords },
				},
			});
		else if (goals.length + adds < MAX_GOALS) {
			adds++;
			cards.push({
				body: "Add this goal?",
				title: goalLine(draft),
				detail: null,
				confirm: "Add it",
				action: { type: "goal_add", goal: draft },
			});
		}
	}
	return cards.length > 0
		? { cards }
		: { line: ASK_GOALS_FULL, reason: "answered" };
}

const namesOf = (recent: PackPurchase[]) =>
	recent
		.map((p) => {
			const what = p.merchant ?? p.category;
			return what ? `${what} ${p.day}` : null;
		})
		.filter((n): n is string => n !== null)
		.slice(0, 3);

export function whichPurchase(recent: PackPurchase[]): string {
	const [a, b, c] = namesOf(recent);
	if (a === undefined)
		return "I don't see a purchase from the last 7 days to attach that to.";
	if (b === undefined) return `Which purchase do you mean? The latest is ${a}.`;
	return `Which purchase do you mean? The latest are ${c === undefined ? `${a} and ${b}` : `${a}, ${b} and ${c}`}.`;
}

export function proposalsFor(
	action: AskReply["action"],
	ctx: ActContext,
): Acted {
	switch (action.type) {
		case "purchase_context": {
			const purchase = action.ref ? ctx.refs.purchases.get(action.ref) : null;
			if (!purchase)
				return {
					line: whichPurchase(ctx.pack.recent),
					reason: namesOf(ctx.pack.recent).length > 0 ? "clarify" : "answered",
				};
			if (action.contextKind === "unclear")
				return { line: ASK_WHICH_KIND, reason: "clarify" };
			return {
				cards: [
					{
						body: "Save this?",
						title: purchase.title,
						detail: PURCHASE_CONTEXT_LABELS[action.contextKind],
						confirm: "Save it",
						action: {
							type: "purchase_context",
							transactionId: purchase.id,
							kind: action.contextKind,
							note: ctx.question.slice(0, 280),
						},
					},
				],
			};
		}
		case "goal_remove": {
			const goal = action.ref ? ctx.refs.goals.get(action.ref) : null;
			if (!goal) return { line: ASK_WHICH_GOAL, reason: "clarify" };
			if (ctx.goals.length <= 1)
				return { line: ASK_ONLY_GOAL, reason: "answered" };
			return {
				cards: [
					{
						body: "Remove this goal?",
						title: goalLine(goal),
						detail: null,
						confirm: "Remove it",
						action: { type: "goal_remove", goalId: goal.id },
					},
				],
			};
		}
		case "pattern_answer": {
			const pattern = action.ref ? ctx.refs.patterns.get(action.ref) : null;
			if (!pattern || action.verdict === "none")
				return { line: ASK_WHICH_PATTERN, reason: "clarify" };
			const title = `${pattern.what.charAt(0).toUpperCase()}${pattern.what.slice(1)}`;
			const fine = action.verdict === "fine";
			return {
				cards: [
					{
						body: fine ? "Mark this as fine for you?" : "Work on this one?",
						title,
						detail: fine
							? "I'll stop bringing it up, and these purchases count as a treat on purpose in your score, up to any limit you've set for them."
							: "I'll draft a goal for it.",
						confirm: fine ? "It's fine" : "Yes",
						action: {
							type: "pattern_answer",
							patternId: pattern.id,
							verdict: action.verdict,
						},
					},
				],
			};
		}
		default:
			return { cards: [] };
	}
}
