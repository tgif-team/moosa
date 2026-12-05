// The status bar's text colour is a native-stack screen option. The app's
// Info.plist uses view-controller-based status bar appearance (the Expo
// template's default), so React Native's imperative `StatusBar.setBarStyle`
// does nothing there. Expo Go is the exception: its own Info.plist has that
// off, so there the style is set app-wide (components/ui/statusBar.ts).
//
// Which native screen iOS asks depends on what is in front:
// - Normally the innermost stack screen that has a style set.
// - Under a glass layer (a transparent modal, which iOS never asks about the
//   status bar) react-native-screens stops at the outermost stack screen,
//   the one with the modal over it.
// So the style goes to every stack screen around this one, from its own up
// to the outermost. Each screen sets it again when it is back in front, so
// closing a layer or leaving a screen gives the next one its own style back.
// Left unset, a screen falls back to "auto", which follows the system theme
// and showed dark text on dark screens.

type Nav = {
	getId(): string | undefined;
	getState(): { type?: string } | undefined;
	getParent(): Nav | undefined;
};

// expo-router wraps the app's root layout in a navigator of its own, built on
// the stack router but drawn in JavaScript: it has no native screen, so a
// style set on it does nothing.
const EXPO_ROUTER_ROOT = "__root";

/** Every native stack screen at or above this navigator, innermost first. */
export function stackScreens<N extends Nav>(nav: N | undefined): N[] {
	const found: Nav[] = [];
	for (let at: Nav | undefined = nav; at; at = at.getParent()) {
		if (at.getState()?.type === "stack" && at.getId() !== EXPO_ROUTER_ROOT)
			found.push(at);
	}
	return found as N[];
}

type BarStyle = "light" | "dark";

/**
 * For the app-wide (Expo Go) status bar: lets the launch frame keep its light
 * icons while the screen under it sets its own style. Styles set during a
 * hold are only remembered, and the last one is applied on release.
 */
export function makeStatusBarHold(apply: (style: BarStyle) => void) {
	let held = false;
	let wanted: BarStyle | undefined;
	return {
		set(style: BarStyle) {
			wanted = style;
			if (!held) apply(style);
		},
		hold(style: BarStyle) {
			held = true;
			apply(style);
		},
		release() {
			if (!held) return;
			held = false;
			if (wanted) apply(wanted);
		},
	};
}
