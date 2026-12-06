import {
	CHECKIN_FEELS,
	CHECKIN_TAGS,
	createGoalSchema,
	OUT_CATEGORIES,
	PURCHASE_CONTEXT_KINDS,
} from "@moosa/shared";
import { z } from "zod";
import { moneyQuestionsFor } from "../../categorise/questions";
import { sizedDraft } from "../../goal-size";
import {
	type ActContext,
	type Acted,
	ASK_WHICH_GOAL,
	goalCards,
	goalRemoveCard,
	goalUpdateCard,
	patternCard,
	purchaseContextCard,
} from "../act";
import {
	CHANGE_WHAT,
	type Change,
	type ChangeDeps,
	type ChangeReply,
	cardsForChanges,
} from "../change";
import type { ToolCtx, WriteResult, WriteTool } from "./types";

const ref = z.string().min(1).max(20);
const amount = z.union([z.number(), z.string().max(40)]);
const category = z.enum(OUT_CATEGORIES as [string, ...string[]]);
const shop = z.string().min(1).max(60);
const WHERE =
	"Say which payment with shop, the shop's name as the user said it (the latest payment there), or with purchase, a ref of a payment the user named. Never guess a ref.";

const NONE: ChangeReply["changes"][number] = {
	what: "undo",
	ref: null,
	category: null,
	group: null,
	mine: null,
	amount: null,
	date: null,
	merchant: null,
	feel: null,
	tags: null,
};

const written = (acted: Acted): WriteResult => {
	if ("cards" in acted) {
		const [card] = acted.cards;
		return card ? { card } : { ask: CHANGE_WHAT };
	}
	return acted.picker ? { picker: acted.line } : { ask: acted.line };
};

const actOf = (ctx: ToolCtx): ActContext => ({
	question: ctx.question,
	pack: ctx.pack,
	refs: ctx.refs,
	goals: [...ctx.refs.goals.values()],
	history: ctx.history,
});

export function writeTools(
	deps: Partial<ChangeDeps> = {},
	questions: typeof moneyQuestionsFor = moneyQuestionsFor,
): WriteTool<any>[] {
	const change = async (ctx: ToolCtx, c: Change) =>
		written(await cardsForChanges(ctx, [c], deps));
	const picked = (ctx: ToolCtx): ToolCtx =>
		ctx.earlier ? { ...ctx, question: `${ctx.earlier} ${ctx.question}` } : ctx;
	const tool = <A>(
		name: string,
		description: string,
		args: z.ZodType<A>,
		card: (args: A, ctx: ToolCtx) => Promise<WriteResult>,
	): WriteTool<A> => ({ kind: "write", name, description, args, card });
	const text = (s: number | string | null | undefined) =>
		s === null || s === undefined ? null : String(s);

	return [
		tool(
			"categorise",
			`Proposes changing what one payment was (its category key), like "my last Spotify charge was entertainment"; the user confirms it with a tap. ${WHERE}`,
			z.object({ purchase: ref.nullish(), shop: shop.nullish(), category }),
			(a, ctx) =>
				change(ctx, {
					...NONE,
					what: "payment",
					ref: a.purchase ?? null,
					merchant: a.shop ?? null,
					category: a.category,
				}),
		),
		tool(
			"categorise_shop",
			"Proposes filing every past and future payment at the same shop or person under one category key, only when the user says everything, all or always there; the user confirms it with a tap. Give shop, the shop's name as the user said it; or purchase, a ref of a payment at that very shop. Never guess a ref.",
			z.object({ purchase: ref.nullish(), shop: shop.nullish(), category }),
			(a, ctx) =>
				change(ctx, {
					...NONE,
					what: "everything_at",
					ref: a.purchase ?? null,
					merchant: a.shop ?? null,
					category: a.category,
				}),
		),
		tool(
			"label_person",
			"Proposes remembering the user's own words about a person they pay, without a category; the user confirms it with a tap. purchase is a ref of a payment to that person, words the user's words about them.",
			z.object({ purchase: ref, words: z.string().min(1).max(280) }),
			(a, ctx) =>
				change(ctx, { what: "label", ref: a.purchase, words: a.words }),
		),
		tool(
			"file_under_trip",
			"Proposes filing one payment under a trip or event; the user confirms it with a tap. purchase is a purchase ref, trip the trip's name as the user said it.",
			z.object({ purchase: ref, trip: z.string().min(1).max(60) }),
			(a, ctx) =>
				change(ctx, {
					...NONE,
					what: "payment",
					ref: a.purchase,
					group: a.trip,
				}),
		),
		tool(
			"purchase_context",
			"Proposes saving why the user bought something (planned, needed, treat, rough day, impulse); the user confirms it with a tap. purchase is a purchase ref.",
			z.object({ purchase: ref, kind: z.enum(PURCHASE_CONTEXT_KINDS) }),
			async (a, ctx) =>
				written(purchaseContextCard(a.purchase, a.kind, actOf(ctx))),
		),
		tool(
			"goal_add",
			"Proposes adding a new goal; the user confirms it with a tap. draft is the whole goal.",
			z.object({ draft: createGoalSchema }),
			async (a, ctx) =>
				// #240: sized from the user's real spending (lib/goal-size.ts).
				sizedDraft(ctx, a.draft, (draft) =>
					written(goalCards([draft], [...ctx.refs.goals.values()])),
				),
		),
		tool(
			"goal_update",
			"Proposes replacing one goal with a changed version; the user confirms it with a tap. goal is the goal ref, draft the whole changed goal.",
			z.object({ goal: ref, draft: createGoalSchema }),
			async (a, ctx) => {
				const target = ctx.refs.goals.get(a.goal);
				return target
					? // #240: sized from the user's real spending (lib/goal-size.ts).
						sizedDraft(ctx, a.draft, (draft) => ({
							card: goalUpdateCard(draft, target),
						}))
					: { ask: ASK_WHICH_GOAL };
			},
		),
		tool(
			"teach_answer",
			"Proposes the goal that comes with one of Moosa's open questions, so the user can say yes to it; the user confirms it with a tap. question is an id from open_questions.",
			z.object({ question: z.string().min(1).max(60) }),
			async (a, ctx) => {
				const found = (
					await questions(ctx.userId, ctx.at).catch(() => [])
				).find((q) => q.id === a.question);
				return found?.offer
					? written(goalCards([found.offer], [...ctx.refs.goals.values()]))
					: { ask: CHANGE_WHAT };
			},
		),
		tool(
			"open_deck",
			"Opens the question deck, where the user swipes through every question Moosa has about their purchases. Call it when the user wants to sort, categorise or go through their purchases or questions in bulk. It shows a button under your answer.",
			z.object({}),
			async () => ({ open: "questions" }),
		),
		tool(
			"goal_remove",
			"Proposes removing one goal, when the user wants to drop, delete, stop or get rid of it (never change it instead); the user confirms it with a tap. goal is the goal ref.",
			z.object({ goal: ref }),
			async (a, ctx) => written(goalRemoveCard(a.goal, actOf(ctx))),
		),
		tool(
			"purchase_add",
			"Proposes adding a cash purchase that is not in the records; the user confirms it with a tap. amount and merchant come from the user's words, date is YYYY-MM-DD (today when not said).",
			z.object({
				amount,
				merchant: z.string().min(1).max(60),
				category: category.nullish(),
				date: z.string().max(10).nullish(),
			}),
			(a, ctx) =>
				change(ctx, {
					...NONE,
					what: "add",
					amount: text(a.amount),
					merchant: a.merchant,
					category: a.category ?? null,
					date: a.date ?? null,
				}),
		),
		tool(
			"purchase_remove",
			`Proposes removing one cash purchase the user added by hand, when they want it deleted or removed; the user confirms it with a tap. A payment that came from the bank can't be removed: the tool then answers with ask, and you pass that on. ${WHERE}`,
			z.object({ purchase: ref.nullish(), shop: shop.nullish() }),
			(a, ctx) =>
				change(ctx, {
					...NONE,
					what: "remove",
					ref: a.purchase ?? null,
					merchant: a.shop ?? null,
				}),
		),
		tool(
			"split",
			"Proposes counting only the user's own part of a shared payment; the user confirms it with a tap. purchase is a purchase ref; mine is their part, or amount the others' part as the user said it.",
			z.object({
				purchase: ref,
				mine: z.enum(["half", "third", "quarter"]).nullish(),
				amount: amount.nullish(),
			}),
			(a, ctx) =>
				change(picked(ctx), {
					...NONE,
					what: "split",
					ref: a.purchase,
					mine: a.mine ?? null,
					amount: text(a.amount),
				}),
		),
		tool(
			"money_in_set",
			"Proposes saving what some money that came in was (an income category key); the server finds the money in from the user's words and the user confirms it with a tap. amount and date only as the user said them.",
			z.object({
				category: z.string().max(40),
				amount: amount.nullish(),
				date: z.string().max(10).nullish(),
			}),
			(a, ctx) =>
				change(picked(ctx), {
					...NONE,
					what: "money_in",
					category: a.category,
					amount: text(a.amount),
					date: a.date ?? null,
				}),
		),
		tool(
			"trip_rename",
			"Proposes renaming a trip or event; the user confirms it with a tap. trip is its current name, name the new one in the user's words.",
			z.object({ trip: z.string().min(1).max(60), name: z.string().min(1) }),
			(a, ctx) =>
				change(ctx, {
					...NONE,
					what: "group_rename",
					ref: a.trip,
					group: a.name,
				}),
		),
		tool(
			"checkin",
			"Proposes saving how a day felt; the user confirms it with a tap. date is YYYY-MM-DD (yesterday when not said), with up to three tags.",
			z.object({
				date: z.string().max(10).nullish(),
				feel: z.enum(CHECKIN_FEELS),
				tags: z.array(z.enum(CHECKIN_TAGS)).max(3).nullish(),
			}),
			(a, ctx) =>
				change(ctx, {
					...NONE,
					what: "checkin",
					date: a.date ?? null,
					feel: a.feel,
					tags: a.tags ?? null,
				}),
		),
		tool(
			"budget",
			"Proposes a new monthly budget; the user confirms it with a tap. amount as the user said it.",
			z.object({ amount }),
			(a, ctx) =>
				change(ctx, { ...NONE, what: "budget", amount: text(a.amount) }),
		),
		tool(
			"pattern_answer",
			"Proposes the user's answer to a pattern: fine for them, or yes to work on it; the user confirms it with a tap. pattern is the pattern ref.",
			z.object({ pattern: ref, verdict: z.enum(["yes", "tweak", "fine"]) }),
			async (a, ctx) => written(patternCard(a.pattern, a.verdict, actOf(ctx))),
		),
		tool(
			"undo_last",
			"Proposes taking back the last change the user confirmed; the user confirms it with a tap.",
			z.object({}),
			(_a, ctx) => change(ctx, NONE),
		),
	];
}
