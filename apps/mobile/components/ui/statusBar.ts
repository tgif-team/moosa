import { useFocusEffect, useNavigation } from "expo-router";
import { useCallback } from "react";
import { nearestStack } from "@/lib/status-bar";

/**
 * Light text over a dark hero or glass, dark text on the light page. Set again
 * whenever the screen gains focus, so one screen's style never leaks onto the
 * next. Works in Expo Go, dev builds and release builds alike.
 */
export function useStatusBarStyle(style: "light" | "dark") {
	const navigation = useNavigation();
	useFocusEffect(
		useCallback(() => {
			nearestStack(navigation)?.setOptions({ statusBarStyle: style });
		}, [navigation, style]),
	);
}
