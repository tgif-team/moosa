import { type CreateGoal, goalSubjectWords } from "@moosa/shared";
import { amountsIn, plain, USUAL_QUESTION } from "./goal-draft";
import { usualFor } from "./goal-progress";
import { formatMoney } from "./money";

// #240/#249: a spending limit is sized from what the user really spends.
// "15 000 less a week" sets the limit at the usual minus 15 000; a limit with
// no amount in the user's words starts 15 % under the usual. Before Moosa
// knows the usual (the learning period), it asks once instead of guessing.

type Limit = Extract<CreateGoal, { type: "limit" }>;

/** How far under the usual a limit with no amount of the user's starts. */
export const FIRST_STEP = 0.15;
const STEP = 500;

const round = (n: number) => Math.round(n / STEP) * STEP;

const PERIOD = { day: "day", week: "week", month: "month" } as const;

/**
 * The cut in "15000 less", "15 000 Ft less", "15k less" or the Hungarian
 * "15000-rel kevesebb": an amount straight before "less" or "kevesebb".
 * Null for a plain cap ("less delivery, 10 000 a week").
 */
export function cutIn(words: string): number | null {
	const text = plain(words);
	const match = text.match(
		/(\d{1,3}(?:[ .,]\d{3})+|\d+)\s*(k\b|ezer|ezret)?(?:\s*(?:ft|huf|forint))?\s*(?:-?\s*(?:tal|tel|rel|ral|al|el|val|vel)\b)?\s*(?:less|kevesebb)\b/,
	);
	if (!match) return null;
	const value = Number(match[1]?.replace(/\D/g, "")) * (match[2] ? 1000 : 1);
	return value >= STEP ? value : null;
}

export const askUsual = (g: Limit) =>
	`${USUAL_QUESTION}${goalSubjectWords(g.subject)} yet. About how much do you spend on it a ${PERIOD[g.period]} now?`;

export const askTooMuch = (g: Limit, usual: number, cut: number) => {
	const cur = g.cap.currency;
	return `You usually spend about ${formatMoney(usual, cur)} a ${PERIOD[g.period]} on ${goalSubjectWords(g.subject)}, so ${formatMoney(cut, cur)} less leaves nothing. Stop it completely, or take a smaller step?`;
};

export type Sized = { goal: CreateGoal } | { ask: string };

/** Pure: a limit sized from `usual` (null while learning); other goals pass. */
export function sizeLimit(goal: CreateGoal, usual: number | null): Sized {
	if (goal.type !== "limit") return { goal };
	const { usual: _u, cut: _c, ...bare } = goal;
	const cur = goal.cap.currency;
	const cut = cutIn(goal.originalWords);
	const said = amountsIn(plain(goal.originalWords)).length > 0;
	if (cut === null && said) {
		// The user named the limit: kept, with the usual shown next to it.
		return usual === null
			? { goal: bare }
			: {
					goal: {
						...bare,
						usual: { amount: String(round(usual)), currency: cur },
					},
				};
	}
	if (usual === null) return { ask: askUsual(goal) };
	const shown = { amount: String(round(usual)), currency: cur };
	if (cut !== null) {
		const cap = round(usual - cut);
		if (cap < STEP) return { ask: askTooMuch(goal, round(usual), cut) };
		return {
			goal: {
				...bare,
				cap: { amount: String(cap), currency: cur },
				usual: shown,
				cut: { amount: String(cut), currency: cur },
			},
		};
	}
	// No amount: one realistic step down. Nothing usual to cut from keeps the draft.
	if (usual < STEP) return { goal: { ...bare, usual: shown } };
	const cap = Math.max(STEP, round(usual * (1 - FIRST_STEP)));
	return {
		goal: {
			...bare,
			cap: { amount: String(cap), currency: cur },
			usual: shown,
		},
	};
}

/**
 * A draft sized from the user's own spending. `usualSaid` is what the user
 * answered to `askUsual`, used while Moosa has no usual of its own.
 */
export async function sizeGoal(
	userId: string,
	goal: CreateGoal,
	opts: { usualSaid?: number | null; now?: Date } = {},
): Promise<Sized> {
	if (goal.type !== "limit") return { goal };
	const usual =
		(await usualFor(userId, goal, opts.now).catch(() => null)) ??
		opts.usualSaid ??
		null;
	return sizeLimit(goal, usual);
}

/**
 * For Moosa's goal tools (#262): the draft sized from the user's spending,
 * handed to `then` for the card, or Moosa's one question instead. When
 * Moosa's last turn asked for the usual, this message's amount is it.
 */
export async function sizedDraft<R>(
	ctx: {
		userId: string;
		at: Date;
		question: string;
		history: { from: string; text: string }[];
	},
	draft: CreateGoal,
	then: (goal: CreateGoal) => R | Promise<R>,
): Promise<R | { ask: string }> {
	const asked = ctx.history.at(-1);
	const usualSaid =
		asked && asked.from !== "user" && asked.text.startsWith(USUAL_QUESTION)
			? (amountsIn(plain(ctx.question))[0] ?? null)
			: null;
	const sized = await sizeGoal(ctx.userId, draft, { usualSaid, now: ctx.at });
	return "ask" in sized ? { ask: sized.ask } : then(sized.goal);
}
