import { z } from "zod";
import { dateTimeSchema } from "./common";

/**
 * GET /api/moospause (#142): whether the MoosPause extension is signed in to
 * this account, read from the sign-in sessions (no table of its own).
 *
 * - `signedIn`: a live session from desktop Chrome (or another Chromium
 *   browser), which is only ever the extension: the app's own sessions come
 *   from the phone.
 * - `lastPauseAt`: when the extension last paused a checkout, or null.
 */
export const moosPauseStatusSchema = z.object({
	signedIn: z.boolean(),
	lastPauseAt: dateTimeSchema.nullable(),
});
export type MoosPauseStatus = z.infer<typeof moosPauseStatusSchema>;
