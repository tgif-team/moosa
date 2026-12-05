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

export function fineKinds(
	input: ScoreInput,
	fine: FinePattern[],
): { kinds: Record<string, "treat">; labels: Record<string, string> } {
	const kinds: Record<string, "treat"> = {};
	const labels: Record<string, string> = {};
	if (fine.length === 0) return { kinds, labels };
	const ordered = [...fine].sort((a, b) => a.key.localeCompare(b.key));
	const usable = ordered.flatMap((p) => {
		try {
			return [
				{
					p,
					goal: {
						...swapDraft(p),
						id: `fine:${p.key}`,
					} as Extract<Goal, { type: "swap" }>,
				},
			];
		} catch {
			return [];
		}
	});
	if (usable.length === 0) return { kinds, labels };
	const goals = usable.map((u) => u.goal);
	const { days } = prepare({
		...input,
		goals,
		goalMatches: undefined,
		purchaseContext: {},
		plannedTransactionIds: [],
		fineLabels: undefined,
	});
	usable.forEach(({ p, goal }) => {
		for (const day of days.values())
			for (const x of swapHits(day, goal).avoid)
				if (!x.reflection && !(x.t.id in kinds)) {
					kinds[x.t.id] = "treat";
					labels[x.t.id] = p.situation.label;
				}
	});
	return { kinds, labels };
}
