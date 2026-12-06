import { z } from "zod";
import { dateSchema, idSchema, moneySchema } from "./common";

export const scoreContributorSchema = z.object({
	points: z.number().int(),
	label: z.string().min(1),
	transactionId: idSchema.nullable(),
});

export const dailyScoreSchema = z.object({
	date: dateSchema,
	score: z.number().int().min(0).max(100),
	contributors: z.array(scoreContributorSchema),
	insight: z.string().min(1),
});

export type ScoreContributor = z.infer<typeof scoreContributorSchema>;
export type DailyScore = z.infer<typeof dailyScoreSchema>;

// Additive (issue #9): the richer daily review the score engine returns.
// See docs/SCORE.md. dailyScoreSchema above stays as it is.

export const scoreStageSchema = z.enum(["learning", "early", "full"]);

export type ScoreStage = z.infer<typeof scoreStageSchema>;

export const learningProgressSchema = z.object({
	daysCounted: z.number().int().min(0),
	daysNeeded: z.number().int().min(1),
	purchasesCounted: z.number().int().min(0),
	purchasesNeeded: z.number().int().min(1),
});

export type LearningProgress = z.infer<typeof learningProgressSchema>;

export const SCORE_TIERS = [
	{ key: "green", label: "In rhythm", min: 67, max: 100 },
	{ key: "yellow", label: "Steady", min: 40, max: 66 },
	{ key: "red", label: "Off rhythm", min: 0, max: 39 },
] as const;

export const scoreTierKeySchema = z.enum(["green", "yellow", "red"]);

export const scoreTierSchema = z.object({
	key: scoreTierKeySchema,
	label: z.enum(["In rhythm", "Steady", "Off rhythm"]),
});

export type ScoreTier = z.infer<typeof scoreTierSchema>;

/** The tier for a 0–100 score: 67–100 green, 40–66 yellow, 0–39 red. */
export function tierForScore(score: number): ScoreTier {
	const t =
		SCORE_TIERS.find((x) => score >= x.min) ??
		SCORE_TIERS[SCORE_TIERS.length - 1];
	return { key: t.key, label: t.label };
}

export const contributorKeySchema = z.enum([
	"goals",
	"spending_rhythm",
	"conscious_choices",
	"day_fit",
]);

export type ContributorKey = z.infer<typeof contributorKeySchema>;

export const scoreContributorDetailSchema = z.object({
	key: contributorKeySchema,
	/** 0–100; null when the contributor had no data that day and was left out. */
	value: z.number().int().min(0).max(100).nullable(),
	/** Share of the score actually applied after redistribution (0 when left out). */
	weight: z.number().min(0).max(1),
	reason: z.string().min(1),
	transactionIds: z.array(idSchema),
});

export type ScoreContributorDetail = z.infer<
	typeof scoreContributorDetailSchema
>;

const limitCheckIn = z.object({
	type: z.literal("limit"),
	goalId: idSchema,
	label: z.string().min(1),
	subject: z.string().min(1),
	period: z.enum(["day", "week", "month"]),
	periodStart: dateSchema,
	periodEnd: dateSchema,
	cap: moneySchema,
	spentSoFar: moneySchema,
	/** What an even pace would have used by the end of the reviewed day. */
	evenPaceToDate: moneySchema,
	yesterday: moneySchema,
	/** Yesterday's spend as a share of the period cap, 0–1+ (0.22 = 22%). */
	yesterdayShareOfCap: z.number().min(0),
	status: z.enum(["under_pace", "on_pace", "over_pace", "over_cap"]),
	/** Remaining cap divided by the days left, from today; never negative. */
	todayRoom: moneySchema,
	daysLeft: z.number().int().min(1),
	transactionIds: z.array(idSchema),
});

const swapCheckIn = z.object({
	type: z.literal("swap"),
	goalId: idSchema,
	label: z.string().min(1),
	avoid: z.string().min(1),
	prefer: z.string().min(1),
	periodStart: dateSchema,
	periodEnd: dateSchema,
	avoidCount: z.number().int().min(0),
	preferCount: z.number().int().min(0),
	yesterdayAvoid: z.number().int().min(0),
	yesterdayPrefer: z.number().int().min(0),
	status: z.enum(["on_track", "slipping", "no_data"]),
	transactionIds: z.array(idSchema),
});

const saveTowardCheckIn = z.object({
	type: z.literal("save_toward"),
	goalId: idSchema,
	label: z.string().min(1),
	target: moneySchema,
	by: dateSchema,
	every: z.enum(["week", "month"]).optional(),
	daysLeft: z.number().int().min(0),
	/** Target spread evenly over the days left (progress is not tracked yet). */
	perDayNeeded: moneySchema,
	saved: moneySchema.optional(),
	status: z.enum(["untracked", "on_track", "behind"]),
});

export const goalCheckInSchema = z.discriminatedUnion("type", [
	limitCheckIn,
	swapCheckIn,
	saveTowardCheckIn,
]);

export type GoalCheckIn = z.infer<typeof goalCheckInSchema>;

export const todaysRoomSchema = z.object({
	goalId: idSchema,
	label: z.string().min(1),
	amount: moneySchema,
	daysLeft: z.number().int().min(1),
});

export type TodaysRoom = z.infer<typeof todaysRoomSchema>;

export const dailyReviewSchema = z
	.object({
		/** The reviewed day (normally yesterday), Europe/Budapest. */
		date: dateSchema,
		stage: scoreStageSchema,
		learning: learningProgressSchema,
		/** Null while learning. */
		score: z.number().int().min(0).max(100).nullable(),
		tier: scoreTierSchema.nullable(),
		contributors: z.array(scoreContributorDetailSchema),
		insight: z.string().min(1),
		goalCheckIns: z.array(goalCheckInSchema),
		/** The tightest limit goal's room for today; null without limit goals. */
		todaysRoom: todaysRoomSchema.nullable(),
	})
	.superRefine((r, ctx) => {
		if ((r.stage === "learning") !== (r.score === null)) {
			ctx.addIssue({
				code: "custom",
				message: "score must be null exactly when stage is learning",
				path: ["score"],
			});
		}
		if ((r.score === null) !== (r.tier === null)) {
			ctx.addIssue({
				code: "custom",
				message: "tier must be null exactly when score is null",
				path: ["tier"],
			});
		} else if (r.score !== null && r.tier?.key !== tierForScore(r.score).key) {
			ctx.addIssue({
				code: "custom",
				message: "tier does not match score",
				path: ["tier"],
			});
		}
	});

export type DailyReview = z.infer<typeof dailyReviewSchema>;
