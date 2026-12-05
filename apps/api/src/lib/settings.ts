// Per-user settings (packages/db/src/tables/settings.ts). No row means the
// defaults, so every user starts with the AI reading their purchases.
import { db, userSettings } from "@moosa/db";
import { PRIVACY_DEFAULTS, type PrivacySettings } from "@moosa/shared";

export async function privacySettings(
	userId: string,
): Promise<PrivacySettings> {
	const row = await db.query.userSettings.findFirst({
		where: (s, { eq }) => eq(s.userId, userId),
	});
	return row
		? { aiUsesPurchaseDetails: row.aiUsesPurchaseDetails }
		: { ...PRIVACY_DEFAULTS };
}

/** Whether the AI may read this user's purchases (on unless they turned it off). */
export async function aiUsesPurchaseDetails(userId: string): Promise<boolean> {
	return (await privacySettings(userId)).aiUsesPurchaseDetails;
}

export async function savePrivacySettings(
	userId: string,
	settings: PrivacySettings,
): Promise<PrivacySettings> {
	const updatedAt = new Date();
	await db
		.insert(userSettings)
		.values({ userId, ...settings, updatedAt })
		.onConflictDoUpdate({
			target: userSettings.userId,
			set: { ...settings, updatedAt },
		});
	return settings;
}
