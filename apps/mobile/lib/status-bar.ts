// The status bar's text colour is a native-stack screen option. The app's
// Info.plist uses view-controller-based status bar appearance (the Expo
// template's default), so React Native's imperative `StatusBar.setBarStyle`
// does nothing there. A screen inside the tabs has no stack screen of its own,
// so the option goes to the nearest stack above it.

type Nav = {
	getState(): { type?: string } | undefined;
	getParent(): Nav | undefined;
};

/** The navigator itself if it is a stack, else the nearest stack above it. */
export function nearestStack<N extends Nav>(nav: N | undefined): N | undefined {
	let at: Nav | undefined = nav;
	while (at && at.getState()?.type !== "stack") at = at.getParent();
	return at as N | undefined;
}
