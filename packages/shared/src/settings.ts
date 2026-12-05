import { z } from "zod";

/**
 * GET and PUT /api/settings/privacy. `aiUsesPurchaseDetails` is on by
 * default: the AI reads the user's purchases to notice habits and to word the
 * daily insight and the Pause question. Off: rule wording only.
 */
export const privacySettingsSchema = z.object({
	aiUsesPurchaseDetails: z.boolean(),
});
export type PrivacySettings = z.infer<typeof privacySettingsSchema>;

export const PRIVACY_DEFAULTS: PrivacySettings = {
	aiUsesPurchaseDetails: true,
};
