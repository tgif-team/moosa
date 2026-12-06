import { type NotificationData, notificationDataSchema } from "@moosa/shared";

// What a push means to the phone (docs/NOTIFICATIONS.md), without the phone's
// modules so it can be tested in Node. notifications.ts plugs these in.

export type NotificationRoute =
	| { pathname: "/transaction/[id]"; params: { id: string } }
	| {
			pathname: "/options";
			params: { category: string; messageId: string };
	  }
	| { pathname: "/gym-week"; params: { week: string } }
	| "/moosa";

function parse(data: unknown): NotificationData | null {
	const parsed = notificationDataSchema.safeParse(data);
	return parsed.success ? parsed.data : null;
}

/** The screen a tap on a push opens, or null for a push the app doesn't know. */
export function notificationRoute(data: unknown): NotificationRoute | null {
	const push = parse(data);
	if (!push) return null;
	switch (push.type) {
		case "purchase":
			return {
				pathname: "/transaction/[id]",
				params: { id: push.transactionId },
			};
		case "pattern":
			return {
				pathname: "/options",
				params: { category: push.category, messageId: push.messageId },
			};
		case "nudge":
			return push.category === null
				? "/moosa"
				: {
						pathname: "/options",
						params: { category: push.category, messageId: push.messageId },
					};
		case "gym-week":
			return { pathname: "/gym-week", params: { week: push.week } };
	}
}

/**
 * Whether a push that arrives while the app is in front shows a banner.
 * Pattern pushes and nudges stay silent: Today already shows their card.
 */
export function showsInForeground(data: unknown): boolean {
	// #272: the planned local nudges (lib/nudge-notifications.ts) always show,
	// so the demo can stay in the app while the phone buzzes.
	if ((data as { source?: unknown } | null)?.source === "moosa-nudge")
		return true;
	const type = parse(data)?.type;
	return type === "purchase" || type === "gym-week";
}

/**
 * Where one tap leads, once: the same key a second time gives null. `seen`
 * keeps the keys of the taps already handled.
 */
export function takeTap(
	seen: Set<string>,
	key: string,
	data: unknown,
): NotificationRoute | null {
	if (seen.has(key)) return null;
	seen.add(key);
	return notificationRoute(data);
}
