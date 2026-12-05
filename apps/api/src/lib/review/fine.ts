import type { Goal, PatternSituation } from "@moosa/shared";
import { swapDraft } from "../patterns/swap-draft";
import { prepare } from "../score/days";
import { periodOf, swapHits } from "../score/goals";
import type { ScoreInput } from "../score/types";

export type FinePattern = {
	key: string;
	category: string;
	situation: PatternSituation;
};

/**
 * #144: the purchases the user's "Fine for me" patterns cover, as the
 * answer "A treat, on purpose" given in advance. Order of a purchase's
 * answer (docs/SCORE.md, "What Moosa learned (#144)"): the user's own
 * answer, then a fine pattern, then Moosa's hard-day guess (#145). So the
 * inner `prepare` sees no answers and no hard-day marks: a guess must not
 * change which purchases a pattern covers. A broken pattern is skipped
 * with a warning naming its key; the others still apply.
 *
 * #182: on a category with a limit goal, a pattern covers a purchase only
 * while the goal's period stays within its limit with that purchase in it
 * (`withinLimits`). A purchase that takes the period over the limit, and
 * every one after it, counts against the goal as before.
 */
export function fineKinds(
	input: ScoreInput,
	fine: FinePattern[],
): { kinds: Record<string, "treat">; labels: Record<string, string> } {
	const kinds: Record<string, "treat"> = {};
	const labels: Record<string, string> = {};
	if (fine.length === 0) return { kinds, labels };
	const ordered = [...fine].sort((a, b) => a.key.localeCompare(b.key));
	const skip = (key: string, err: unknown) =>
		console.warn(`fineKinds: skipped fine pattern "${key}"`, err);
	const usable = ordered.flatMap((p) => {
		try {
			const goal = {
				...swapDraft(p),
				id: `fine:${p.key}`,
			} as Extract<Goal, { type: "swap" }>;
			return [{ p, goal }];
		} catch (err) {
			skip(p.key, err);
			return [];
		}
	});
	if (usable.length === 0) return { kinds, labels };
	let days: ReturnType<typeof prepare>["days"];
	try {
		({ days } = prepare({
			...input,
			goals: usable.map((u) => u.goal),
			goalMatches: undefined,
			purchaseContext: {},
			plannedTransactionIds: [],
			fineLabels: undefined,
			hardDay: undefined,
		}));
	} catch (err) {
		console.warn("fineKinds: fine patterns skipped for this review", err);
		return { kinds, labels };
	}
	for (const { p, goal } of usable) {
		try {
			const hits: string[] = [];
			for (const day of days.values())
				for (const x of swapHits(day, goal).avoid)
					if (!x.reflection) hits.push(x.t.id);
			for (const id of hits)
				if (!(id in kinds)) {
					kinds[id] = "treat";
					labels[id] = p.situation.label;
				}
		} catch (err) {
			skip(p.key, err);
		}
	}
	return withinLimits(input, kinds, labels);
}

type Covered = {
	kinds: Record<string, "treat">;
	labels: Record<string, string>;
};

/**
 * #182: drops covered purchases that take a limit goal's period (the
 * Monday-to-Sunday week, the day or the month, as the goal says) over its
 * limit. Every purchase on the goal counts toward the period's running
 * total, oldest first, covered or not; a covered purchase stays covered
 * only when the total including it is still at most the limit. Whole
 * purchases only: one that crosses the limit is not covered at all.
 */
function withinLimits(
	input: ScoreInput,
	kinds: Covered["kinds"],
	labels: Covered["labels"],
): Covered {
	const limits = input.goals.filter(
		(g): g is Extract<Goal, { type: "limit" }> => g.type === "limit",
	);
	if (limits.length === 0 || Object.keys(kinds).length === 0)
		return { kinds, labels };
	const over = new Set<string>();
	try {
		const { days } = prepare({
			...input,
			purchaseContext: {},
			plannedTransactionIds: [],
			fineLabels: undefined,
			hardDay: undefined,
		});
		const all = [...days.values()].flatMap((d) => d.purchases);
		all.sort(
			(a, b) =>
				a.t.occurredAt.localeCompare(b.t.occurredAt) ||
				a.t.id.localeCompare(b.t.id),
		);
		for (const g of limits) {
			const cap = Number(g.cap.amount);
			const spent = new Map<string, number>();
			for (const x of all) {
				if (x.goals.get(g.id) !== "subject") continue;
				const start = periodOf(x.date, g.period).start;
				const total = (spent.get(start) ?? 0) + x.amount;
				spent.set(start, total);
				if (total > cap && x.t.id in kinds) over.add(x.t.id);
			}
		}
	} catch (err) {
		console.warn("fineKinds: limit check skipped for this review", err);
		return { kinds, labels };
	}
	if (over.size === 0) return { kinds, labels };
	const keep = Object.keys(kinds).filter((id) => !over.has(id));
	return {
		kinds: Object.fromEntries(keep.map((id) => [id, kinds[id]])),
		labels: Object.fromEntries(keep.map((id) => [id, labels[id]])),
	};
}
