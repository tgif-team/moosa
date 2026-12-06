// The Money hero's one insight (#267, D7): of everything Moosa could say about
// a period, the single most useful thing, and the action that goes with it.
// Ranked: a category running over its usual (set a limit), then unplanned
// buys (see them), then money sent to friends (see who), then where it went.
import type { Goal, PeriodAction, PeriodSummary } from "@moosa/shared";
import { formatMoney } from "../money";

export type Insight = {
	/** The rules' sentence: true, short, and the fallback for the AI. */
	text: string;
	/** What the AI's sentence must be about. */
	focus: string;
	action: PeriodAction | null;
};

const m = (x: { amount: string; currency: string }) =>
	formatMoney(Number(x.amount), x.currency);

/** At least this far over the usual median, in forints and as a share. */
const OVER_MIN = 2000;
const OVER_SHARE = 0.15;
const FRIENDS_MIN = 2000;

/** A cap that reads as a decision: the usual, rounded up to the next 1 000. */
const capOf = (median: number) =>
	Math.max(1000, Math.ceil(median / 1000) * 1000);

export function pickInsight(p: PeriodSummary, goals: Goal[]): Insight {
	const limited = new Set(
		goals.flatMap((g) => (g.type === "limit" ? [g.subject] : [])),
	);
	if (p.unit !== "day") {
		const overs = p.categories
			.filter((c) => c.status === "above" && c.usual)
			.map((c) => ({
				c,
				by: Number(c.spent.amount) - Number(c.usual?.median.amount ?? 0),
				median: Number(c.usual?.median.amount ?? 0),
			}))
			.filter((x) => x.by >= Math.max(OVER_MIN, x.median * OVER_SHARE))
			.sort((a, b) => b.by - a.by);
		// A limit is offered on the biggest overshoot that has none yet; one
		// that already has a limit only opens its purchases.
		const open = overs.find((x) => !limited.has(x.c.category));
		const over = open ?? overs[0];
		if (over) {
			const by = { amount: over.by.toFixed(2), currency: p.currency };
			// The headline's words when it is about this category, else our own,
			// so the sentence and the button always talk about the same thing.
			const text = p.why.headline.startsWith(over.c.label)
				? p.why.headline
				: `${over.c.label} came to ${m(over.c.spent)}, ${m(by)} more than usual.`;
			if (open)
				return {
					text,
					focus: `${over.c.label} is ${m(by)} above the usual. Suggest a limit, kindly.`,
					action: {
						kind: "limit",
						category: over.c.category,
						label: over.c.label,
						cap: {
							amount: capOf(over.median).toFixed(2),
							currency: p.currency,
						},
						period: p.unit === "week" ? "week" : "month",
					},
				};
			return {
				text,
				focus: `${over.c.label} is ${m(by)} above the usual, despite the user's limit on it.`,
				action: {
					kind: "panel",
					panel: "where",
					category: over.c.category,
				},
			};
		}
	}
	const unplanned = p.impulse.rows.length;
	if (unplanned >= 2)
		return {
			text: `${unplanned} unplanned buys came to ${m(p.impulse.total)}.`,
			focus: `${unplanned} unplanned buys, ${m(p.impulse.total)} together.`,
			action: { kind: "filter", filter: "unplanned", count: unplanned },
		};
	const f = p.friends;
	if (f.net.sign === "down" && Number(f.net.amount) >= FRIENDS_MIN)
		return {
			text: `You sent friends ${m(f.sent)}; ${m(f.back)} came back so far.`,
			focus: `Money sent to friends: ${m(f.sent)}, back so far ${m(f.back)}.`,
			action: { kind: "panel", panel: "friends", category: null },
		};
	const top = p.categories[0];
	return {
		text: p.why.headline,
		focus: p.why.headline,
		action: top
			? { kind: "panel", panel: "where", category: top.category }
			: null,
	};
}
