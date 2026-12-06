import { z } from "zod";
import { idSchema } from "./common";
import { moosaOptionSchema, positionSchema } from "./moosa";

// Push notifications (docs/NOTIFICATIONS.md): what a push carries, so the
// phone knows which screen a tap opens, and the user's switches.

export const notificationDataSchema = z.discriminatedUnion("type", [
	z.object({ type: z.literal("purchase"), transactionId: idSchema }),
	z.object({
		type: z.literal("pattern"),
		messageId: idSchema,
		patternId: idSchema,
		category: z.string().min(1),
	}),
	z.object({
		type: z.literal("nudge"),
		messageId: idSchema,
		category: z.string().min(1).nullable(),
	}),
	// The weekly gym question (#145); `week` is the Monday it starts on.
	z.object({ type: z.literal("gym-week"), week: z.string().min(1) }),
]);

export type NotificationData = z.infer<typeof notificationDataSchema>;
export type NotificationType = NotificationData["type"];

/** `headsUps` covers pattern pushes and nudges. All on until switched off. */
export const notificationPrefsSchema = z.object({
	purchases: z.boolean(),
	headsUps: z.boolean(),
	gym: z.boolean(),
});

export type NotificationPrefs = z.infer<typeof notificationPrefsSchema>;

/** `POST /api/moosa/options`. The position is used once and never stored. */
export const moosaOptionsRequestSchema = z.object({
	category: z.string().min(1).max(40),
	position: positionSchema.optional(),
});

/** Up to two places, best first; empty when none fits. */
export const moosaOptionsResponseSchema = z.object({
	options: z.array(moosaOptionSchema).max(2),
});

export type MoosaOptionsResponse = z.infer<typeof moosaOptionsResponseSchema>;
