import {
	type CreateGoal,
	categoryWords,
	type Goal,
	goalPurpose,
	type MoosaCard,
	PURCHASE_CONTEXT_LABELS,
} from "@moosa/shared";
import { MAX_GOALS } from "../goals";
import { formatMoney } from "../money";
import { CHAT_CONTEXT_CLOSED_MESSAGE } from "../purchase-context/rules";
import { numbersIn } from "../review/insight";
import { categoryKey } from "../score/days";
import type { AskPack, AskRefs, AskReply, HistoryTurn } from "./ask";
import type { PackPurchase } from "./purchases";

export const ASK_WHICH_KIND =
	"Was it planned, needed, a treat, a rough day, or did you just want it?";
export const ASK_WHICH_PATTERN = "Which pattern do you mean?";
export const ASK_WHICH_GOAL = "Which goal do you mean?";
export const ASK_ONLY_GOAL =
	"That's your only goal, and Moosa needs one. I can change it instead.";
export const ASK_GOALS_FULL =
	"You already have three goals. Tell me which one this should replace, or remove one first.";
export const WHICH_MONEY_IN = "Which one:";

export type ActContext = {
	question: string;
	pack: AskPack;
	refs: AskRefs;
	goals: Goal[];
	/** The conversation so far, oldest first (#197). */
	history?: HistoryTurn[];
};
export type Acted =
	| { cards: MoosaCard[] }
	| {
			line: string;
			reason: "clarify" | "answered" | "goal" | "unavailable";
			picker?: true;
	  };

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
	const money = formatMoney(Number(goal.target.amount), goal.target.currency);
	const day = (date: string) => dateFmt.format(new Date(`${date}T00:00:00Z`));
	const amount = goal.every
		? `${money} every ${goal.every}${goal.until ? ` until ${day(goal.until)}` : ""}`
		: `${money} by ${day(goal.by)}`;
	// What the saving is for comes first (#227); "save" is not said twice.
	const purpose = goalPurpose(
		goal.originalWords,
		"Saving",
		amount,
		`Save ${amount}`,
	);
	if (!purpose) return `Save ${amount}`;
	const head = `${purpose.charAt(0).toUpperCase()}${purpose.slice(1)}`;
	return /^sav(e|ings?)\b/i.test(purpose)
		? `${head}: ${amount}`
		: `${head}: save ${amount}`;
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

export function goalUpdateCard(draft: CreateGoal, target: Goal): MoosaCard {
	// The goal keeps its own words, so the card shows those (#227).
	const goal = { ...draft, originalWords: target.originalWords };
	return {
		body: "Change this goal?",
		title: goalLine(goal),
		detail: `replaces: ${goalLine(target)}`,
		confirm: "Change it",
		action: { type: "goal_update", goalId: target.id, goal },
	};
}

export function goalAddCard(draft: CreateGoal): MoosaCard {
	return {
		body: "Add this goal?",
		title: goalLine(draft),
		detail: null,
		confirm: "Add it",
		action: { type: "goal_add", goal: draft },
	};
}

export function goalCards(drafts: CreateGoal[], goals: Goal[]): Acted {
	const cards: MoosaCard[] = [];
	let adds = 0;
	for (const draft of drafts) {
		const target = targetFor(draft, goals);
		if (target) cards.push(goalUpdateCard(draft, target));
		else if (goals.length + adds < MAX_GOALS) {
			adds++;
			cards.push(goalAddCard(draft));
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

export const WHICH_PURCHASE = "Which purchase do you mean?";

/** Purchases nobody has explained yet come first (#197). */
const unsaidFirst = (recent: PackPurchase[]) => [
	...recent.filter((p) => !p.said),
	...recent.filter((p) => p.said),
];

export function whichPurchase(recent: PackPurchase[]): string {
	const [a, b, c] = namesOf(unsaidFirst(recent));
	if (a === undefined)
		return "I don't see a purchase from the last 7 days to attach that to.";
	if (b === undefined) return `${WHICH_PURCHASE} The latest is ${a}.`;
	return `${WHICH_PURCHASE} The latest are ${c === undefined ? `${a} and ${b}` : `${a}, ${b} and ${c}`}.`;
}

export const has = (text: string, word: string) =>
	new RegExp(
		`(^|[^\\p{L}])${word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^\\p{L}])`,
		"iu",
	).test(text);

/**
 * #197: whether the user's words point at this purchase: its shop, its
 * category, its amount, or a day only it has. Moosa's own "Which purchase do
 * you mean?" lists every candidate, so it never counts.
 */
export function purchaseNamed(
	p: PackPurchase & { named?: true },
	recent: PackPurchase[],
	question: string,
	history: HistoryTurn[] = [],
): boolean {
	if (p.named) return true;
	const text = [
		question,
		...history
			.filter((t) => t.from === "user" || !t.text.startsWith(WHICH_PURCHASE))
			.map((t) => t.text),
	].join("\n");
	if (p.merchant && has(text, p.merchant)) return true;
	// "food delivery" is named by "delivery" too; short words ("fast", "out")
	// say too little alone.
	if (
		p.category &&
		[p.category, ...p.category.split(" ").filter((w) => w.length >= 6)].some(
			(w) => has(text, w),
		)
	)
		return true;
	const amount = String(Math.round(Number(p.amount)));
	if (numbersIn(text).some((n) => String(Math.round(Number(n))) === amount))
		return true;
	return has(text, p.day) && recent.filter((r) => r.day === p.day).length === 1;
}

export function purchaseContextCard(
	ref: string | null,
	kind: AskReply["action"]["contextKind"],
	ctx: ActContext,
): Acted {
	const purchase = ref ? ctx.refs.purchases.get(ref) : null;
	if (purchase?.settled)
		return { line: CHAT_CONTEXT_CLOSED_MESSAGE, reason: "answered" };
	const packed = ctx.pack.recent.find((p) => p.ref === ref);
	if (
		!purchase ||
		!packed ||
		// #236: the purchase open on screen is named by "this".
		(ctx.pack.viewing?.purchase !== ref &&
			!purchaseNamed(packed, ctx.pack.recent, ctx.question, ctx.history))
	)
		return {
			line: whichPurchase(ctx.pack.recent),
			reason: namesOf(ctx.pack.recent).length > 0 ? "clarify" : "answered",
		};
	if (kind === "unclear") return { line: ASK_WHICH_KIND, reason: "clarify" };
	if (packed.said === kind)
		return {
			line: `That one is already saved: ${purchase.title}, \u201c${PURCHASE_CONTEXT_LABELS[kind]}\u201d.`,
			reason: "answered",
		};
	return {
		cards: [
			{
				body: "Save this?",
				title: purchase.title,
				detail: PURCHASE_CONTEXT_LABELS[kind],
				confirm: "Save it",
				action: {
					type: "purchase_context",
					transactionId: purchase.id,
					kind,
					note: ctx.question.slice(0, 280),
				},
			},
		],
	};
}

export function goalRemoveCard(ref: string | null, ctx: ActContext): Acted {
	const goal = ref ? ctx.refs.goals.get(ref) : null;
	if (!goal) return { line: ASK_WHICH_GOAL, reason: "clarify" };
	if (ctx.goals.length <= 1) return { line: ASK_ONLY_GOAL, reason: "answered" };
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

export function patternCard(
	ref: string | null,
	verdict: AskReply["action"]["verdict"],
	ctx: ActContext,
): Acted {
	const pattern = ref ? ctx.refs.patterns.get(ref) : null;
	if (!pattern || verdict === "none")
		return { line: ASK_WHICH_PATTERN, reason: "clarify" };
	const title = `${pattern.what.charAt(0).toUpperCase()}${pattern.what.slice(1)}`;
	const fine = verdict === "fine";
	return {
		cards: [
			{
				body: fine ? "Mark this as fine for you?" : "Work on this one?",
				title,
				detail: fine
					? "I'll stop bringing it up, and these purchases count as a treat on purpose in your score, up to any limit you've set for them."
					: "I'll draft a goal for it.",
				confirm: fine ? "It's fine" : "Yes",
				action: { type: "pattern_answer", patternId: pattern.id, verdict },
			},
		],
	};
}

export function proposalsFor(
	action: AskReply["action"],
	ctx: ActContext,
): Acted {
	switch (action.type) {
		case "purchase_context":
			return purchaseContextCard(action.ref, action.contextKind, ctx);
		case "goal_remove":
			return goalRemoveCard(action.ref, ctx);
		case "pattern_answer":
			return patternCard(action.ref, action.verdict, ctx);
		default:
			return { cards: [] };
	}
}
