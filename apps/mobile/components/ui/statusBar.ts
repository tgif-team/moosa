import { useFocusEffect, useNavigation } from "expo-router";
import { useCallback } from "react";
import { stackScreens } from "@/lib/status-bar";

/**
 * Light text over a dark hero or glass, dark text on the light page. Set again
 * whenever the screen gains focus, so one screen's style never leaks onto the
 * next, and closing a glass layer gives the screen below its own style back.
 * Works in Expo Go, dev builds and release builds alike.
 */
export function useStatusBarStyle(style: "light" | "dark") {
	const navigation = useNavigation();
	useFocusEffect(
		useCallback(() => {
			for (const screen of stackScreens(navigation))
				screen.setOptions({ statusBarStyle: style });
		}, [navigation, style]),
	);
}
