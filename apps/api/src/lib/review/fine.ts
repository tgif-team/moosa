import type { Goal, PatternSituation } from "@moosa/shared";
import { swapDraft } from "../patterns/swap-draft";
import { prepare } from "../score/days";
import { swapHits } from "../score/goals";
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
	return { kinds, labels };
}
