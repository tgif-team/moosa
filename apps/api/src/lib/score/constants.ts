/**
 * Every tunable number of the daily score (docs/SCORE.md) lives here.
 * SCORE.md fixes the weights, the dead zone, the calibration target, the
 * stage thresholds and the tiers (tiers: SCORE_TIERS in @moosa/shared).
 * The rest are our own choices; change them here only.
 */

export const SCORE_TIME_ZONE = "Europe/Budapest";
export const DEFAULT_CURRENCY = "HUF";

/** Contributor values are 0–100; 60 means "your usual". */
export const NEUTRAL = 60;
/** The calibrated score of a typical day, and of a day with no data at all. */
export const TYPICAL_SCORE = 60;

export const WEIGHTS = {
	goals: 0.4,
	spending_rhythm: 0.25,
	conscious_choices: 0.2,
	day_fit: 0.15,
} as const;

// Stages
export const LEARNING_DAYS_NEEDED = 7;
export const LEARNING_PURCHASES_NEEDED = 10;
export const FULL_STAGE_DAYS = 28;

// Baseline
export const BASELINE_MAX_DAYS = 90;
export const WEEKDAY_MIN_SAMPLES = 3;
/** Usual spend never counts as lower than this share of the mean day. */
export const USUAL_FLOOR_SHARE_OF_MEAN = 0.25;

// Spending rhythm
export const DEAD_ZONE_LOW = 0.8;
export const DEAD_ZONE_HIGH = 1.2;
/** Points lost per unit of ln(ratio / 1.2) above the dead zone. 2× usual ≈ 34, 3× ≈ 14. */
export const RHYTHM_OVER_SLOPE = 50;
/** "A little better than usual": the most spending less can add. */
export const RHYTHM_UNDER_CAP = 6;
/** Ratio at which the under-usual bonus is full (linear from 0.8 down to this). */
export const RHYTHM_UNDER_FULL_AT = 0.4;
/** A planned exception day expects this multiple of the usual (unless the event gives an amount). */
export const EXCEPTION_MULTIPLIER = 2.5;

// Goals
export const LIMIT_HELD_UNDER_PACE = 70;
export const LIMIT_HELD_OVER_PACE = NEUTRAL;
/** Within pace after a matching purchase: 60 at the pace line, up to +6 below it. */
export const LIMIT_WITHIN_PACE_BONUS = 6;
/** Points lost per unit of ln(position) above the pace line. 1.5× pace ≈ 42, 2× ≈ 29. */
export const LIMIT_OVER_PACE_SLOPE = 45;
/** Ceiling once the whole period cap is used up. */
export const LIMIT_OVER_CAP_MAX = 25;
/** Allowance runs one day ahead, so the first purchase of a week is not over pace. */
export const PACE_GRACE_DAYS = 1;
/** Check-in "on pace" band around the even pace. */
export const ON_PACE_BAND = 0.1;
export const SWAP_AVOID_VALUE = 30;
export const SWAP_PREFER_VALUE = 85;
/** Continuing after a Pause with a reason (or a planned purchase) halves an off-goal cost. */
export const CONSCIOUS_COST_FACTOR = 0.5;

// Conscious choices (points added to NEUTRAL, then clamped 0–100)
export const PAUSE_LEFT_POINTS = 25;
export const PAUSE_CONTINUED_FITTING_POINTS = 6;
export const OFF_GOAL_IMPULSE_POINTS = -16;
export const PLANNED_PURCHASE_POINTS = 6;
export const LATE_NIGHT_IMPULSE_POINTS = -12;
/** A "rough day" answer (#65) keeps this share of the off-goal and late-night costs. */
export const ROUGH_DAY_PENALTY_FACTOR = 0.5;
/** Local hours counted as late night: from LATE_NIGHT_START to LATE_NIGHT_END (exclusive). */
export const LATE_NIGHT_START = 22;
export const LATE_NIGHT_END = 4;
/** Categories that can be a late-night impulse (a taxi home or a bar on a night out is not). */
export const IMPULSE_CATEGORIES = [
	"fast_food",
	"delivery",
	"shopping",
	"entertainment",
	"other",
];
/** A Pause reflection links to a purchase on the same day when the totals are this close. */
export const REFLECTION_AMOUNT_TOLERANCE = 0.15;

// Day fit
export const LONG_DAY_HOURS = 7;
export const DAY_FIT_MIN_SIMILAR_DAYS = 3;
/** Holding up on a hard day may add more than the rhythm bonus. */
export const DAY_FIT_UNDER_CAP = 12;

// Calibration
export const CALIBRATION_WINDOW_DAYS = 28;
export const CALIBRATION_MIN_DAYS = 5;
export const CALIBRATION_MAX_SHIFT = 15;

// Day load (#145): how demanding a day was against the user's own days (score/day-load.ts)
/** Days before the reviewed one that the day-load baseline looks at. */
export const DAY_LOAD_WINDOW_DAYS = 28;
/** Fewest comparable days before day load says anything relative. */
export const DAY_LOAD_MIN_DAYS = 3;
/** Comparable days for full confidence: every same weekday of the window, or this many busy days. */
export const DAY_LOAD_FULL_WEEKDAY_DAYS = 4;
export const DAY_LOAD_FULL_ALL_DAYS = 10;
/** Smallest spread a deviation is measured in (so a perfectly regular user is not alarmed by 10 minutes). */
export const DAY_LOAD_MIN_SPREAD_HOURS = 1;
export const DAY_LOAD_MIN_SPREAD_MINUTES = 60;
/** Deviations up to this many spreads are "your usual" (half an hour at the floor). */
export const DAY_LOAD_DEAD_ZONE_Z = 0.5;
/** Largest deviation (in spreads, after the dead zone) one signal can contribute. */
export const DAY_LOAD_MAX_Z = 4;
/** Weights of the signals in the load sum (heaviness = 1 − e^(−load)). */
export const DAY_LOAD_WEIGHTS = {
	bookedHours: 0.45,
	lateEnd: 0.35,
	earlyStart: 0.2,
	/** Times (1 − the share of comparable days that had one too). */
	deadline: 0.5,
} as const;

// Hard-day purchases (#145, docs/SCORE.md "Hard-day purchases", score/hard-day.ts)
/**
 * The decision model's probability that a get-through purchase was about
 * getting through a demanding day. At or above HARD_DAY_EXCUSE_AT Moosa is
 * fairly sure: the purchase counts as if the user had answered "Rough day".
 * From HARD_DAY_ASK_AT up to that it is unsure: the purchase stays in the
 * day's ask set with "Rough day" suggested. Below: normal. Our own choices:
 * high enough that an automatic excuse is rare and explainable, wide enough
 * that a borderline day asks instead of guessing.
 */
export const HARD_DAY_EXCUSE_AT = 0.75;
export const HARD_DAY_ASK_AT = 0.4;
/** Below this day-load heaviness the day is usual for the user: nothing is asked or excused. */
export const HARD_DAY_MIN_HEAVINESS = 0.2;
/** Below this day-load confidence there is too little calendar history to call a day hard. */
export const HARD_DAY_MIN_CONFIDENCE = 0.5;
/** Categories that get you through a day: quick food, coffee and snacks, delivery, a taxi or ride. */
export const GET_THROUGH_CATEGORIES: Readonly<Record<string, string>> = {
	fast_food: "quick food",
	canteen: "quick food",
	coffee: "coffee or a snack",
	delivery: "delivery",
	transport: "a taxi or ride",
};
/** More than this multiple of the user's usual amount for the category is a big spend. */
export const GET_THROUGH_BIG_FACTOR = 2;
/** Purchases in the category (last 90 days) needed before its usual amount is used. */
export const GET_THROUGH_MIN_SAMPLES = 3;
/** Without a usual amount: the cap is the larger of this and half the usual day. */
export const GET_THROUGH_FALLBACK_CAP: Readonly<Record<string, number>> = {
	HUF: 6000,
};
export const GET_THROUGH_FALLBACK_CAP_OTHER = 25;
export const GET_THROUGH_FALLBACK_DAY_SHARE = 0.5;
/** Past answers count as "a similar situation" within this heaviness of the purchase's day. */
export const HARD_DAY_SIMILAR_HEAVINESS = 0.25;
/** Past answers sent to the model as examples, newest first. */
export const HARD_DAY_MAX_EXAMPLES = 8;
/** Weight of the day's heaviness against past answers in the rule estimate. */
export const HARD_DAY_PRIOR_WEIGHT = 2;
/** A habit, not a hard day: the same weekday and category excused this often in HARD_DAY_HABIT_DAYS. */
export const HARD_DAY_HABIT_TIMES = 3;
export const HARD_DAY_HABIT_DAYS = 28;
