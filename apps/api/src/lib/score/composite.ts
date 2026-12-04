import { consciousChoices } from "./choices";
import { WEIGHTS } from "./constants";
import { dayFit } from "./day-fit";
import { dayOf, type Prepared } from "./days";
import { goalsContributor } from "./goals";
import { spendingRhythm } from "./rhythm";
import type { ContributorResult } from "./types-internal";

export type RawDay = {
	contributors: (ContributorResult & { weight: number })[];
	/** Weighted mean of the contributors with data; null when none had data. */
	raw: number | null;
};

/**
 * The uncalibrated composite for one day: each contributor's weight is
 * shared among the ones that have data that day.
 */
export function rawDay(p: Prepared, date: string): RawDay {
	const day = dayOf(p, date);
	const goals = goalsContributor(p, day);
	const list: ContributorResult[] = [
		{
			key: goals.key,
			value: goals.value,
			reason: goals.reason,
			transactionIds: goals.transactionIds,
		},
		spendingRhythm(p, day),
		consciousChoices(p, day, goals.offGoalIds),
		dayFit(p, day),
	];
	const total = list.reduce(
		(s, c) => s + (c.value === null ? 0 : WEIGHTS[c.key]),
		0,
	);
	const contributors = list.map((c) => ({
		...c,
		weight: c.value === null || total === 0 ? 0 : WEIGHTS[c.key] / total,
	}));
	const raw =
		total === 0
			? null
			: contributors.reduce((s, c) => s + (c.value ?? 0) * c.weight, 0);
	return { contributors, raw };
}
