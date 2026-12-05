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
	const goals = ordered.map(
		(p) =>
			({
				...swapDraft(p),
				id: `fine:${p.key}`,
			}) as Extract<Goal, { type: "swap" }>,
	);
	const { days } = prepare({
		...input,
		goals,
		goalMatches: undefined,
		purchaseContext: {},
		plannedTransactionIds: [],
		fineLabels: undefined,
	});
	goals.forEach((goal, n) => {
		for (const day of days.values())
			for (const x of swapHits(day, goal).avoid)
				if (!(x.t.id in kinds)) {
					kinds[x.t.id] = "treat";
					labels[x.t.id] = ordered[n].situation.label;
				}
	});
	return { kinds, labels };
}
