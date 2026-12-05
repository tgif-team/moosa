import { z } from "zod";

/**
 * GET and PUT /api/settings/privacy. Both switches are on by default.
 *
 * - `aiUsesPurchaseDetails`: the AI reads the user's purchases to notice
 *   habits, word the daily insight and the Pause question, and decide which
 *   purchases count toward a goal. Off: rules only.
 * - `aiUsesCalendar` (#65): the AI reads calendar event titles to spot
 *   birthdays, trips and other special days. Off: a short keyword list.
 *
 * PUT takes either switch or both and returns the whole settings.
 */
export const privacySettingsSchema = z.object({
	aiUsesPurchaseDetails: z.boolean(),
	aiUsesCalendar: z.boolean(),
});
export type PrivacySettings = z.infer<typeof privacySettingsSchema>;

export const privacySettingsUpdateSchema = privacySettingsSchema
	.partial()
	.strict()
	.refine((s) => Object.keys(s).length > 0, "Send at least one setting.");
export type PrivacySettingsUpdate = z.infer<typeof privacySettingsUpdateSchema>;

export const PRIVACY_DEFAULTS: PrivacySettings = {
	aiUsesPurchaseDetails: true,
	aiUsesCalendar: true,
};
