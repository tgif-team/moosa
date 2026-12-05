import { isRunningInExpoGo } from "expo";
import { useFocusEffect, useNavigation } from "expo-router";
import { useCallback } from "react";
import { StatusBar } from "react-native";
import { makeStatusBarHold, stackScreens } from "@/lib/status-bar";

// Expo Go is its own app with its own Info.plist, where view-controller-based
// status bar appearance is off. There a native-stack screen option does
// nothing, and react-native-screens logs an error each time one is set ("you
// have to change UIViewControllerBasedStatusBarAppearance key in the
// Info.plist to YES"). React Native's app-wide call is the one that works
// there. A build of Moosa itself has the key on (Expo's template), where it
// is the other way round: see lib/status-bar.ts.
const APP_WIDE = isRunningInExpoGo();

// The launch frame holds the bar light while it covers the screen, whatever
// the screen under it asks for; the last ask is applied when the frame lets go.
// In builds of Moosa this works too while no native screen is mounted, and the
// first frames before JavaScript are covered by plugins/with-launch-status-bar.
const hold = makeStatusBarHold((style) =>
	StatusBar.setBarStyle(
		style === "light" ? "light-content" : "dark-content",
		true,
	),
);

export function holdStatusBar(style: "light" | "dark") {
	hold.hold(style);
}

export function releaseStatusBar() {
	hold.release();
}

/**
 * Light text over a dark hero or glass, dark text on the light page. Set again
 * whenever the screen gains focus, so one screen's style never leaks onto the
 * next, and closing a glass layer gives the screen below its own style back.
 * Expo Go takes it app-wide; dev builds and release builds take it as a
 * native-stack screen option.
 */
export function useStatusBarStyle(style: "light" | "dark") {
	const navigation = useNavigation();
	useFocusEffect(
		useCallback(() => {
			if (APP_WIDE) {
				hold.set(style);
				return;
			}
			for (const screen of stackScreens(navigation))
				screen.setOptions({ statusBarStyle: style });
		}, [navigation, style]),
	);
}
