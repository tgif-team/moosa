// Per-user settings (packages/db/src/tables/settings.ts). No row means the
// defaults, so every user starts with the AI reading their purchases and
// their calendar titles.
import { db, userSettings } from "@moosa/db";
import {
	PRIVACY_DEFAULTS,
	type PrivacySettings,
	type PrivacySettingsUpdate,
} from "@moosa/shared";

export async function privacySettings(
	userId: string,
): Promise<PrivacySettings> {
	const row = await db.query.userSettings.findFirst({
		where: (s, { eq }) => eq(s.userId, userId),
	});
	return row
		? {
				aiUsesPurchaseDetails: row.aiUsesPurchaseDetails,
				aiUsesCalendar: row.aiUsesCalendar,
			}
		: { ...PRIVACY_DEFAULTS };
}

/** Whether the AI may read this user's purchases (on unless they turned it off). */
export async function aiUsesPurchaseDetails(userId: string): Promise<boolean> {
	return (await privacySettings(userId)).aiUsesPurchaseDetails;
}

/** Saves the switches given; the others keep their value. Returns all of them. */
export async function savePrivacySettings(
	userId: string,
	update: PrivacySettingsUpdate,
): Promise<PrivacySettings> {
	const updatedAt = new Date();
	const next = { ...(await privacySettings(userId)), ...update };
	await db
		.insert(userSettings)
		.values({ userId, ...next, updatedAt })
		.onConflictDoUpdate({
			target: userSettings.userId,
			set: { ...update, updatedAt },
		});
	return next;
}
