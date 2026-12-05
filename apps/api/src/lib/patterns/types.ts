import type { Money, Pattern } from "@moosa/shared";

/** A pattern as the detector finds it, before storage, wording and verdicts. */
export type DetectedPattern = Pick<
	Pattern,
	"situation" | "category" | "matched" | "of" | "typicalTime" | "evidence"
> & {
	/** Stable across runs: the same situation and category give the same key. */
	key: string;
	usualCost: Money;
	weeklyCost: Money;
	/** Days of history `weeklyCost` is averaged over. */
	coveredDays: number;
	/** Training-day and hard-day convenience patterns (#145); else absent. */
	care?: Pattern["care"];
};

export type Detection = { patterns: DetectedPattern[]; learning: boolean };
