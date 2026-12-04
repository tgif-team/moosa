import type { ContributorKey } from "@moosa/shared";

/** One contributor for one day, before rounding and weighting. */
export type ContributorResult = {
	key: ContributorKey;
	/** 0–100, unrounded; null when the contributor had no data. */
	value: number | null;
	reason: string;
	transactionIds: string[];
};
