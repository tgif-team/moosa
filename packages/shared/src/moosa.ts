import { z } from "zod";
import { dateTimeSchema, idSchema, moneySchema } from "./common";

export const MOOSA_SENDER_ID = "moosa";

export const moosaKindSchema = z.enum(["pause", "purchase", "nudge"]);

/** A real place to eat that a nudge can name (#72). */
export const moosaOptionSchema = z.object({
	placeId: z.string().min(1),
	name: z.string().min(1),
	price: moneySchema,
	walkMinutes: z.number().int().nonnegative(),
	line: z.string().min(1).max(300),
});

export type MoosaOption = z.infer<typeof moosaOptionSchema>;

export const moosaMessageSchema = z.object({
	v: z.literal(1),
	id: idSchema,
	kind: moosaKindSchema,
	body: z.string().min(1).max(300),
	goalWords: z.string().nullable(),
	evidence: z.string().nullable(),
	/** Absent or null when no place fits. */
	option: moosaOptionSchema.nullish(),
	createdAt: dateTimeSchema,
});

export type MoosaMessage = z.infer<typeof moosaMessageSchema>;

/** Where the phone is now (#147): picks a place by distance; not stored. */
export const positionSchema = z.object({
	lat: z.number().min(-90).max(90),
	lng: z.number().min(-180).max(180),
});

export const demoNudgeSchema = z.object({
	at: z.iso.datetime({ offset: true }).optional(),
	force: z.boolean().optional(),
	moment: z.literal("tuesday").optional(),
	position: positionSchema.optional(),
});

/** The app came to the front (#147). The position goes in the body only. */
export const moosaOpenSchema = z.object({
	position: positionSchema.optional(),
});

export const pushTokenSchema = z.object({
	token: z.string().regex(/^Expo(nent)?PushToken\[.+\]$/),
});

export const MOOSA_QUESTION_MAX = 300;

export const moosaAnswerReasonSchema = z.enum([
	"answered",
	"busy",
	"too_long",
	"ai_off",
	"advice",
	"off_topic",
	"no_data",
	"goal",
	"not_in_data",
	"today_pending",
	"unavailable",
	"blocked",
]);

export type MoosaAnswerReason = z.infer<typeof moosaAnswerReasonSchema>;

export const moosaAnswerSchema = z.object({
	type: z.literal("answer"),
	body: z.string().min(1).max(600),
	reason: moosaAnswerReasonSchema.optional().catch(undefined),
	suggestions: z
		.array(z.string().min(1).max(MOOSA_QUESTION_MAX))
		.max(3)
		.optional()
		.catch(undefined),
});

export type MoosaAnswer = z.infer<typeof moosaAnswerSchema>;

export const inboxRefreshSchema = z.object({ type: z.literal("refresh") });
