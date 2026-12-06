import { z } from "zod";
import { moosaViewingSchema } from "./moosa";

/** #236: the longest line the strip above the Moosa button shows. */
export const MOOSA_LINE_MAX = 120;

/**
 * `GET /api/moosa-line` query: the screen open, plus the purchase or day it
 * shows. The server resolves `transactionId` from the user's own data only.
 */
export const moosaLineQuerySchema = moosaViewingSchema.pick({
	screen: true,
	transactionId: true,
	date: true,
});

export type MoosaLineQuery = z.infer<typeof moosaLineQuerySchema>;

/**
 * One short line for the screen, or null when there is nothing useful to say.
 * `key` is a short stable id of the line's content, so a dismissal can be
 * remembered: the same line on the same screen keeps the same key.
 */
export const moosaLineSchema = z.object({
	line: z.string().min(1).max(MOOSA_LINE_MAX).nullable(),
	key: z.string().min(1).max(32),
});

export type MoosaLine = z.infer<typeof moosaLineSchema>;
