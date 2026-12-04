import { rawDay } from "./composite";
import {
	CALIBRATION_MAX_SHIFT,
	CALIBRATION_MIN_DAYS,
	CALIBRATION_WINDOW_DAYS,
	TYPICAL_SCORE,
} from "./constants";
import type { Prepared } from "./days";
import { addDays, clamp, median } from "./util";

export type Calibration = {
	shift: number;
	/** Median raw composite of the trailing days, or null if too few. */
	typicalRaw: number | null;
	daysUsed: number;
};

/**
 * Personal calibration. The raw composite of each of the 28 days before
 * `date` is computed with the same function (each against its own trailing
 * baseline); days without any data are skipped. The shift moves their
 * median to 60. It never depends on calibrated scores, so it is not
 * circular, and it only looks backwards, so a day's score is stable once
 * the following days arrive. With fewer than 5 such days the shift is 0;
 * it is capped at ±15 so one odd month cannot swing the scale.
 */
export function calibrationFor(p: Prepared, date: string): Calibration {
	const raws: number[] = [];
	for (let i = 1; i <= CALIBRATION_WINDOW_DAYS; i++) {
		const d = addDays(date, -i);
		if (!p.firstDataDate || d < p.firstDataDate) break;
		const r = rawDay(p, d).raw;
		if (r !== null) raws.push(r);
	}
	if (raws.length < CALIBRATION_MIN_DAYS)
		return { shift: 0, typicalRaw: null, daysUsed: raws.length };
	const typicalRaw = median(raws) as number;
	return {
		shift: clamp(
			TYPICAL_SCORE - typicalRaw,
			-CALIBRATION_MAX_SHIFT,
			CALIBRATION_MAX_SHIFT,
		),
		typicalRaw,
		daysUsed: raws.length,
	};
}

/** Raw composite → calibrated integer 0–100. A day with no data scores as a typical day. */
export function calibratedScore(raw: number | null, c: Calibration): number {
	if (raw === null) return TYPICAL_SCORE;
	return Math.round(clamp(raw + c.shift, 0, 100));
}
