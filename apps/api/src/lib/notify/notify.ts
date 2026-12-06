// The server's one front door for pushes (docs/NOTIFICATIONS.md, "One front
// door"): the user's switches, quiet hours, the daily limit and duplicates are
// decided here, then pushToUser sends. Demo pushes skip it on purpose.
import {
	and,
	db,
	eq,
	inArray,
	notificationLog,
	notificationPrefs,
	pushTokens,
	sql,
} from "@moosa/db";
import type {
	NotificationData,
	NotificationPrefs,
	NotificationType,
} from "@moosa/shared";
import { pushToUser } from "../moosa/push";
import { isPendingDeletion } from "../pending-deletion";
import { localParts } from "../score/util";

const TIME_ZONE = "Europe/Budapest";
const DAY_MS = 86_400_000;
export const QUIET_FROM_HOUR = 22;
export const QUIET_UNTIL_HOUR = 8;

/** Pushes Moosa starts itself share one limit a day. */
const PROACTIVE = {
	types: ["pattern", "nudge", "gym-week"],
	perDay: 2,
} satisfies { types: NotificationType[]; perDay: number };
/** Pushes answering the user's own purchase have their own. */
const PURCHASES = {
	types: ["purchase"],
	perDay: 4,
} satisfies { types: NotificationType[]; perDay: number };

const SWITCH: Record<NotificationType, keyof NotificationPrefs> = {
	purchase: "purchases",
	pattern: "headsUps",
	nudge: "headsUps",
	"gym-week": "gym",
};

export type Notification = {
	type: NotificationType;
	/** What the push is about; one push per user, type and key. */
	key: string;
	body: string;
	data: NotificationData;
};

export type NotifyReason =
	| "off"
	| "quiet"
	| "daily_limit"
	| "duplicate"
	| "no_device"
	| "deletion";

export type NotifyResult =
	| { sent: true; devices: number }
	| { sent: false; reason: NotifyReason };

export type NotifyDeps = {
	pending: (userId: string) => Promise<boolean>;
	/** Null when the user never touched the switches. */
	prefs: (userId: string) => Promise<NotificationPrefs | null>;
	devices: (userId: string) => Promise<number>;
	/** When pushes of these types were sent, from `since` on. */
	sentSince: (
		userId: string,
		types: NotificationType[],
		since: Date,
	) => Promise<Date[]>;
	/** False when this user, type and key already has its row. */
	claim: (
		userId: string,
		type: NotificationType,
		key: string,
		now: Date,
	) => Promise<boolean>;
	push: (
		userId: string,
		push: { body: string; data: NotificationData },
	) => Promise<number>;
};

export const notifyDefaults: NotifyDeps = {
	// As in pushToUser: a failed lookup doesn't silence everyone.
	pending: (userId) => isPendingDeletion(userId).catch(() => false),
	prefs: async (userId) =>
		(
			await db
				.select({
					purchases: notificationPrefs.purchases,
					headsUps: notificationPrefs.headsUps,
					gym: notificationPrefs.gym,
				})
				.from(notificationPrefs)
				.where(eq(notificationPrefs.userId, userId))
		)[0] ?? null,
	devices: async (userId) =>
		(
			await db
				.select({ token: pushTokens.token })
				.from(pushTokens)
				.where(eq(pushTokens.userId, userId))
		).length,
	sentSince: async (userId, types, since) =>
		(
			await db
				.select({ sentAt: notificationLog.sentAt })
				.from(notificationLog)
				.where(
					and(
						eq(notificationLog.userId, userId),
						inArray(notificationLog.type, types),
						sql`${notificationLog.sentAt} >= ${since.toISOString()}`,
					),
				)
		).map((r) => r.sentAt),
	claim: async (userId, type, key, now) =>
		(
			await db
				.insert(notificationLog)
				.values({ userId, type, key, sentAt: now })
				.onConflictDoNothing()
				.returning({ id: notificationLog.id })
		).length > 0,
	push: (userId, push) => pushToUser(userId, push),
};

const budapest = (at: Date) => localParts(at.toISOString(), TIME_ZONE);

/** 22:00 to 08:00 in Budapest. */
export function isQuietHours(now: Date): boolean {
	const { hour } = budapest(now);
	return hour >= QUIET_FROM_HOUR || hour < QUIET_UNTIL_HOUR;
}

/**
 * Sends one push if every rule allows it. Never throws: after a failure the
 * answer is "no_device", as nothing reached one.
 */
export async function notify(
	userId: string,
	event: Notification,
	opts: { now?: Date } = {},
	deps: Partial<NotifyDeps> = {},
): Promise<NotifyResult> {
	const d = { ...notifyDefaults, ...deps };
	const now = opts.now ?? new Date();
	const no = (reason: NotifyReason): NotifyResult => ({ sent: false, reason });
	try {
		if (await d.pending(userId)) return no("deletion");
		const prefs = await d.prefs(userId);
		if (prefs && !prefs[SWITCH[event.type]]) return no("off");
		if (isQuietHours(now)) return no("quiet");
		if ((await d.devices(userId)) === 0) return no("no_device");

		const limit = event.type === "purchase" ? PURCHASES : PROACTIVE;
		const today = budapest(now).date;
		// A local day is at most 25 hours long.
		const sent = await d.sentSince(
			userId,
			limit.types,
			new Date(now.getTime() - DAY_MS - 3_600_000),
		);
		if (sent.filter((at) => budapest(at).date === today).length >= limit.perDay)
			return no("daily_limit");

		// Claimed before sending: a failed send is not repeated.
		if (!(await d.claim(userId, event.type, event.key, now)))
			return no("duplicate");
		const devices = await d.push(userId, {
			body: event.body,
			data: event.data,
		});
		return devices > 0 ? { sent: true, devices } : no("no_device");
	} catch (e) {
		console.warn(
			`[notify] ${event.type} not sent: ${e instanceof Error ? e.name : "error"}`,
		);
		return no("no_device");
	}
}
