import { z } from "zod";
import { currencySchema, dateSchema } from "./common";

/** Upper bounds for one upload. The API rejects anything larger with a friendly 400. */
export const IMPORT_LIMITS = {
	maxBytes: 2 * 1024 * 1024,
	maxRows: 20_000,
} as const;

/**
 * Upload body for POST /api/import/transactions.
 * Send exactly one of `contentBase64` (preferred: the raw file bytes, so the
 * server can tell UTF-8 from the Windows-1250 that Hungarian banks often use)
 * or `content` (the file already read as text).
 */
export const importUploadSchema = z
	.object({
		filename: z.string().trim().min(1).max(200),
		contentBase64: z.string().max(3_000_000).optional(),
		// Generous here so an oversized file gets the friendly "too large" message.
		content: z.string().max(3_000_000).optional(),
	})
	.refine(
		(b) => (b.contentBase64 === undefined) !== (b.content === undefined),
		{
			message: "Send the file as either content or contentBase64",
		},
	);

export type ImportUpload = z.infer<typeof importUploadSchema>;

export const importQuerySchema = z.object({
	dryRun: z
		.enum(["true", "false", "1", "0"])
		.optional()
		.transform((v) => v === "true" || v === "1"),
});

export const learningStageSchema = z.enum(["learning", "early", "full"]);
export type LearningStage = z.infer<typeof learningStageSchema>;

export const learningSchema = z.object({
	/** Days with a purchase, plus every day an import or bank fetch covered. */
	daysWithData: z.number().int().min(0),
	/** Flexible purchases (fixed costs left out), as the score engine counts. */
	purchases: z.number().int().min(0),
	stage: learningStageSchema,
});

export const weekdaySchema = z.enum([
	"mon",
	"tue",
	"wed",
	"thu",
	"fri",
	"sat",
	"sun",
]);

export const periodSchema = z.object({ from: dateSchema, to: dateSchema });

/** Plain-language habit summary for the "here is what we found" screen. */
export const habitSummarySchema = z.object({
	period: periodSchema.nullable(),
	daysCovered: z.number().int().min(0),
	purchases: z.number().int().min(0),
	/** All money figures below are in this currency (the most used one). */
	currency: currencySchema.nullable(),
	/** Purchases in other currencies: counted, but not in the money figures. */
	otherCurrencyPurchases: z.number().int().min(0),
	/** Rent, bills and subscriptions: shown, but excluded from the score. */
	fixedCosts: z.object({
		purchases: z.number().int().min(0),
		monthly: z.number().int().min(0),
	}),
	/** Average flexible (non-fixed) spend per 30 days, whole currency units. */
	usualMonthlyFlexible: z.number().int().min(0),
	/** Average flexible spend on each weekday, whole currency units. */
	usualPerWeekday: z.record(weekdaySchema, z.number().int().min(0)),
	topCategories: z.array(
		z.object({
			category: z.string(),
			label: z.string(),
			amount: z.number().int().min(0),
			share: z.number().min(0).max(1),
			purchases: z.number().int().min(0),
		}),
	),
	/** Share of flexible spend by time of day; null when no row had a time. */
	timeOfDay: z
		.object({
			morning: z.number().min(0).max(1),
			afternoon: z.number().min(0).max(1),
			evening: z.number().min(0).max(1),
			night: z.number().min(0).max(1),
		})
		.nullable(),
	patterns: z.array(z.string()),
	learning: learningSchema,
});

export type HabitSummary = z.infer<typeof habitSummarySchema>;

export const importResultSchema = z.object({
	dryRun: z.boolean(),
	/** Which layout was recognised, e.g. "revolut", "otp", "generic". */
	layout: z.string(),
	imported: z.number().int().min(0),
	duplicates: z.number().int().min(0),
	skipped: z.object({
		income: z.number().int().min(0),
		transfers: z.number().int().min(0),
		/** Pending, declined or reverted card payments. */
		notCompleted: z.number().int().min(0),
		unparsable: z.number().int().min(0),
	}),
	period: periodSchema.nullable(),
	summary: habitSummarySchema,
});

export type ImportResult = z.infer<typeof importResultSchema>;

/** Error body for every 4xx from the import routes: safe to show as is. */
export const importErrorSchema = z.object({
	error: z.string(),
	code: z.enum([
		"empty",
		"too_large",
		"too_many_rows",
		"not_csv",
		"unknown_layout",
		"no_purchases",
		"bad_request",
	]),
});

export type ImportError = z.infer<typeof importErrorSchema>;

export const ACTIVITY_LIMITS = {
	maxChips: 20,
	maxChipLength: 40,
	maxNote: 500,
};

export const activitiesSchema = z.object({
	/** Chips picked in onboarding, e.g. "gym", "football", "going out". */
	chips: z
		.array(z.string().trim().min(1).max(ACTIVITY_LIMITS.maxChipLength))
		.max(ACTIVITY_LIMITS.maxChips)
		.transform((list) => [...new Set(list)]),
	/** Optional free text: "I play football on Tuesdays". */
	note: z.string().trim().max(ACTIVITY_LIMITS.maxNote).default(""),
});

export type Activities = z.infer<typeof activitiesSchema>;

export const activitiesResponseSchema = z.object({
	chips: z.array(z.string()),
	note: z.string(),
	updatedAt: z.iso.datetime().nullable(),
});

export type ActivitiesResponse = z.infer<typeof activitiesResponseSchema>;
