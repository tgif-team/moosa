import { type MoosaCard, PURCHASE_CONTEXT_LABELS } from "@moosa/shared";
import type { AskPack, AskRefs, AskReply } from "./ask";
import type { PackPurchase } from "./purchases";

export const ASK_WHICH_KIND =
	"Was it planned, needed, a treat, a rough day, or did you just want it?";
export const ASK_PATTERNS_TAB =
	"I can't do that from here yet. You can answer it on the Patterns tab.";
export const ASK_GOAL_LINES = [
	"That's one for the goal chat. I can set it up with you there.",
	"Let's do that in the goal chat, where I can draft it with you.",
	"The goal chat is the place for that. Your message is ready there.",
	"I can help with that in the goal chat.",
	"That sounds like a goal. Open the goal chat and we'll shape it together.",
	"Goals live in the goal chat. I'll pick it up there.",
	"Good one for the goal chat. Tap below and send it.",
	"I plan goals in the goal chat. Your words are waiting there.",
	"Let's take that to the goal chat and work it out.",
	"That's goal chat work. Open it and we'll get started.",
];

export type ActContext = { question: string; pack: AskPack; refs: AskRefs };
export type Acted =
	| { cards: MoosaCard[] }
	| { line: string; reason: "clarify" | "answered" | "goal" };

export const goalHandOff = () =>
	ASK_GOAL_LINES[Math.floor(Math.random() * ASK_GOAL_LINES.length)] ??
	ASK_GOAL_LINES[0] ??
	"";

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
		case "goal_draft":
		case "goal_remove":
			return { line: goalHandOff(), reason: "goal" };
		case "pattern_answer":
			return { line: ASK_PATTERNS_TAB, reason: "answered" };
		default:
			return { cards: [] };
	}
}
