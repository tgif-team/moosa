// The status bar's text colour is a native-stack screen option. The app's
// Info.plist uses view-controller-based status bar appearance (the Expo
// template's default), so React Native's imperative `StatusBar.setBarStyle`
// does nothing there.
//
// The option goes to the outermost stack screen, not the nearest one. The
// glass layers are transparent modals (UIModalPresentationOverFullScreen),
// which iOS never asks about the status bar, and react-native-screens stops
// looking deeper at the first screen that has a modal over it: the outermost
// one. Setting every style there works the same with or without a modal up,
// and each screen sets its style again when it is back in front.

type Nav = {
	getState(): { type?: string } | undefined;
	getParent(): Nav | undefined;
};

/** The outermost stack navigator at or above this navigator. */
export function outermostStack<N extends Nav>(
	nav: N | undefined,
): N | undefined {
	let found: Nav | undefined;
	for (let at: Nav | undefined = nav; at; at = at.getParent()) {
		if (at.getState()?.type === "stack") found = at;
	}
	return found as N | undefined;
}
