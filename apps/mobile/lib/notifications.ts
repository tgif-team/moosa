import { isRunningInExpoGo } from "expo";
import { useRouter } from "expo-router";
import { useEffect } from "react";
import { Platform } from "react-native";
import { showsInForeground, takeTap } from "./notification-route";

// The phone's side of pushes. Importing this module sets how a push shows
// while the app is in front, so it is in place from the start.

// Expo Go has no remote push, and even importing expo-notifications there logs
// a warning, so the module is never loaded inside it.
const Notifications = isRunningInExpoGo()
	? null
	: (require("expo-notifications") as typeof import("expo-notifications"));

Notifications?.setNotificationHandler({
	handleNotification: async (notification) => {
		const show = showsInForeground(notification.request.content.data);
		return {
			shouldShowBanner: show,
			shouldShowList: show,
			shouldPlaySound: false,
			shouldSetBadge: false,
		};
	},
});

/**
 * Android only. Android 13 asks for the notification permission only once the
 * app has a channel, so this comes before asking.
 */
export async function ensureNotificationChannel(): Promise<void> {
	if (!Notifications || Platform.OS !== "android") return;
	await Notifications.setNotificationChannelAsync("default", {
		name: "Moosa",
		importance: Notifications.AndroidImportance.DEFAULT,
	});
}

// Outside the hook: signing out and in again must not replay an old tap.
const handled = new Set<string>();

const useLastResponse =
	Notifications?.useLastNotificationResponse ?? (() => undefined);

/**
 * A tap on a push opens its screen, once per tap, also when the tap started
 * the app. Until `enabled`, the tap waits.
 */
export function useNotificationTaps(enabled: boolean) {
	const router = useRouter();
	const response = useLastResponse();
	useEffect(() => {
		if (!enabled || !response) return;
		const { request, date } = response.notification;
		const route = takeTap(
			handled,
			`${request.identifier}:${date}`,
			request.content.data,
		);
		// So the next start of the app does not open it again.
		Notifications?.clearLastNotificationResponse();
		if (route) router.push(route);
	}, [enabled, response, router]);
}
