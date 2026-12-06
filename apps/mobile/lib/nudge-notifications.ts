// Nudges before the decision (#272) as LOCAL notifications: the server plans
// the next 7 days (`GET /api/nudges/plan`), this phone schedules them with
// "Show me" and "It's fine" buttons, and plans again on every open. Works in
// Expo Go (no remote push needed). The sequence rules: docs/NOTIFICATIONS.md.

import {
	NUDGE_ACTIONS,
	NUDGE_CATEGORY,
	type PlannedNotification,
} from "@moosa/shared";
import { useQueryClient } from "@tanstack/react-query";
import * as Notifications from "expo-notifications";
import { type Href, useRouter } from "expo-router";
import { parseResponse } from "hono/client";
import { useEffect, useRef } from "react";
import { AppState } from "react-native";
import { api } from "./api";
import { patternsKey } from "./patterns-data";

/** Marks our notifications, so plans never touch the gym question or others. */
export const NUDGE_SOURCE = "moosa-nudge";

type NudgeData = {
	source: typeof NUDGE_SOURCE;
	kind: PlannedNotification["kind"];
	url: string;
	patternId: string | null;
	/** The demo's one-shot "Play Tuesday": a re-plan never cancels it. */
	demo?: true;
};

const isNudge = (data: unknown): data is NudgeData =>
	!!data && (data as { source?: unknown }).source === NUDGE_SOURCE;

// Our notifications show as a banner even with the app open: the demo stays
// in the app while the phone buzzes. Anything else keeps its old behaviour.
Notifications.setNotificationHandler({
	handleNotification: async (n) => {
		const ours = isNudge(n.request.content.data);
		return {
			shouldShowBanner: ours,
			shouldShowList: ours,
			shouldPlaySound: ours,
			shouldSetBadge: false,
		};
	},
});

let categoryReady: Promise<unknown> | null = null;
function ensureCategory() {
	categoryReady ??= Notifications.setNotificationCategoryAsync(NUDGE_CATEGORY, [
		{
			identifier: NUDGE_ACTIONS.show,
			buttonTitle: "Show me",
			options: { opensAppToForeground: true },
		},
		{
			identifier: NUDGE_ACTIONS.fine,
			buttonTitle: "It's fine",
			// Opens the app too: Expo Go can't run our code in the background.
			options: { opensAppToForeground: true },
		},
	]).catch(() => {
		categoryReady = null;
	});
	return categoryReady;
}

export type NudgePermission = "granted" | "denied" | "undetermined";

export async function nudgePermission(): Promise<NudgePermission> {
	try {
		const { status } = await Notifications.getPermissionsAsync();
		return status as NudgePermission;
	} catch {
		return "undetermined";
	}
}

/** Asks iOS once (after the app's one-line why), then plans. True if allowed. */
export async function enableNudges(): Promise<boolean> {
	try {
		let { status } = await Notifications.getPermissionsAsync();
		if (status !== "granted")
			({ status } = await Notifications.requestPermissionsAsync({
				ios: { allowAlert: true, allowSound: true, allowBadge: false },
			}));
		if (status !== "granted") return false;
		await replan();
		return true;
	} catch {
		return false;
	}
}

/** iOS ids stay plain: "nudge:<uuid>:<date>" → "nudge_<uuid>_<date>". */
const localId = (id: string) => id.replace(/[^A-Za-z0-9_]/g, "_");

async function schedule(
	n: PlannedNotification,
	fireAt = new Date(n.fireAt),
	demo = false,
) {
	const data: NudgeData = {
		source: NUDGE_SOURCE,
		kind: n.kind,
		url: n.url,
		patternId: n.patternId,
		...(demo ? { demo: true as const } : {}),
	};
	await Notifications.scheduleNotificationAsync({
		identifier: localId(n.id),
		content: {
			title: n.title,
			body: n.body,
			data,
			sound: "default",
			...(n.kind === "nudge" ? { categoryIdentifier: NUDGE_CATEGORY } : {}),
		},
		trigger: {
			type: Notifications.SchedulableTriggerInputTypes.DATE,
			date: fireAt,
		},
	});
}

/** Drops what we scheduled before; never anything else. */
async function cancelOurs() {
	const all = await Notifications.getAllScheduledNotificationsAsync();
	await Promise.all(
		all
			// The app coming back from the permission alert re-plans at once;
			// the demo's notification must survive that.
			.filter((n) => isNudge(n.content.data) && !n.content.data.demo)
			.map((n) => Notifications.cancelScheduledNotificationAsync(n.identifier)),
	);
}

let planning: Promise<void> | null = null;

/** Asks the server for the next 7 days and schedules exactly that. */
export function replan(): Promise<void> {
	planning ??= (async () => {
		try {
			if ((await nudgePermission()) !== "granted") return;
			await ensureCategory();
			const { notifications } = await parseResponse(api.api.nudges.plan.$get());
			await cancelOurs();
			const now = Date.now();
			for (const n of notifications)
				if (new Date(n.fireAt).getTime() > now) await schedule(n);
		} catch {
			// The last plan stays scheduled; the next open tries again.
		} finally {
			planning = null;
		}
	})();
	return planning;
}

/**
 * Demo controls: the next Tuesday's real nudge, as a real local notification
 * in `inSeconds`. Returns false when there is nothing to nudge about.
 */
export async function playDemoNudge(
	inSeconds = 10,
): Promise<
	{ ok: true; title: string } | { ok: false; reason: "permission" | "none" }
> {
	if (!(await enableNudges())) return { ok: false, reason: "permission" };
	await ensureCategory();
	const { notification } = await parseResponse(
		api.api.demo["nudge-now"].$post({ json: { inSeconds } }),
	);
	if (!notification) return { ok: false, reason: "none" };
	await Notifications.cancelScheduledNotificationAsync(
		localId(notification.id),
	).catch(() => {});
	await schedule(notification, new Date(Date.now() + inSeconds * 1000), true);
	return { ok: true, title: notification.title };
}

/**
 * The signed-in shell: plan on mount and whenever the app comes to the front;
 * open what a tap or "Show me" points at; "It's fine" answers right away.
 */
export function useNudgeNotifications(enabled: boolean) {
	const router = useRouter();
	const queryClient = useQueryClient();
	const last = Notifications.useLastNotificationResponse();
	const handled = useRef<string | null>(null);

	useEffect(() => {
		if (!enabled) return;
		void replan();
		let state = AppState.currentState;
		const sub = AppState.addEventListener("change", (next) => {
			if (next === "active" && state !== "active") void replan();
			state = next;
		});
		return () => sub.remove();
	}, [enabled]);

	useEffect(() => {
		if (!enabled || !last) return;
		const { identifier, content } = last.notification.request;
		const key = `${identifier}:${last.actionIdentifier}`;
		if (!isNudge(content.data) || handled.current === key) return;
		handled.current = key;
		const data = content.data;
		void Notifications.clearLastNotificationResponseAsync?.();
		if (last.actionIdentifier === NUDGE_ACTIONS.fine && data.patternId) {
			const at = new URL(`https://x${data.url}`).searchParams.get("at");
			void parseResponse(
				api.api.nudges.choice.$post({
					json: {
						patternId: data.patternId,
						placeId: null,
						choice: "fine",
						...(at ? { at } : {}),
					},
				}),
			)
				.then(() => {
					void queryClient.invalidateQueries({ queryKey: patternsKey });
					void replan();
				})
				.catch(() => {});
			router.push(`${data.url}&answered=fine` as Href);
			return;
		}
		router.push(data.url as Href);
	}, [enabled, last, router, queryClient]);
}
