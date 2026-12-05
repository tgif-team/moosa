import { z } from "zod";
import { dateTimeSchema, idSchema } from "./common";

export const MOOSA_SENDER_ID = "moosa";

export const moosaKindSchema = z.enum(["pause", "purchase", "nudge"]);

export const moosaMessageSchema = z.object({
	v: z.literal(1),
	id: idSchema,
	kind: moosaKindSchema,
	body: z.string().min(1).max(300),
	goalWords: z.string().nullable(),
	evidence: z.string().nullable(),
	createdAt: dateTimeSchema,
});

export type MoosaMessage = z.infer<typeof moosaMessageSchema>;

export const demoNudgeSchema = z.object({
	at: z.iso.datetime({ offset: true }).optional(),
	force: z.boolean().optional(),
});

export const pushTokenSchema = z.object({
	token: z.string().regex(/^Expo(nent)?PushToken\[.+\]$/),
});
