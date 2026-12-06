import {
	type ComponentRef,
	type ReactNode,
	type RefObject,
	useEffect,
	useMemo,
	useRef,
} from "react";
import {
	Animated,
	RefreshControl,
	type ScrollView,
	StyleSheet,
	View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useReduceMotion } from "@/lib/motion";
import { base, colors, space } from "@/lib/theme";
import { HeroScroll } from "./Hero";
import { Dock } from "./MoosaButton";
import { useStatusBarStyle } from "./statusBar";

export type ScreenProps = {
	hero?: ReactNode;
	children: ReactNode;
	scroll?: boolean;
	/** On a tab: the tab bar's dock sits under the page. Off for a screen
	 * opened from a tab, which gets its own dock with the Moosa button. */
	tabBar?: boolean;
	/** Off: no Moosa dock on an opened screen (demo controls). */
	dock?: boolean;
	/** Pull to refresh. Only applies when the screen scrolls. */
	refresh?: { refreshing: boolean; onRefresh: () => void };
	/** The page has a text field: it scrolls clear of the keyboard (iOS). */
	keyboard?: boolean;
	/** The scroll view, for a screen that sends itself back to the top. */
	scrollRef?: RefObject<ComponentRef<typeof ScrollView> | null>;
};

export function Screen({
	hero,
	children,
	scroll = true,
	tabBar = true,
	dock = true,
	refresh,
	keyboard = false,
	scrollRef,
}: ScreenProps) {
	const insets = useSafeAreaInsets();
	const hasHero = hero !== undefined && hero !== null;
	// Light text over the hero, dark on a screen without one.
	useStatusBarStyle(hasHero ? "light" : "dark");
	// The hero's glows slide as the page scrolls. The offset goes from the
	// scroll view to the glows on the native side: React never hears about it.
	const scrollY = useRef(
		new Animated.Value(0, { useNativeDriver: true }),
	).current;
	const reduced = useReduceMotion();
	const follow = hasHero && scroll && !reduced;
	const onScroll = useMemo(
		() =>
			Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], {
				useNativeDriver: true,
			}),
		[scrollY],
	);
	useEffect(() => {
		// With Reduce Motion on, the glows go back to rest and stay there.
		if (!follow) scrollY.setValue(0);
	}, [follow, scrollY]);
	// The tab bar and the Moosa dock sit under the page, not over it, so the
	// page only keeps a little air above them.
	const docked = tabBar || dock;
	const paddingBottom = docked ? space.lg : insets.bottom + space.lg;
	const paddingTop = hasHero ? 0 : insets.top;
	const body = (
		<View style={[styles.body, !scroll && styles.fill]}>{children}</View>
	);

	const ownDock = !tabBar && dock ? <Dock /> : null;
	if (!scroll) {
		return (
			<View style={base.screen}>
				<View style={[styles.fill, { paddingTop, paddingBottom }]}>
					{hero}
					{body}
				</View>
				{ownDock}
			</View>
		);
	}
	const page = (
		<Animated.ScrollView
			ref={scrollRef}
			style={base.screen}
			onScroll={follow ? onScroll : undefined}
			scrollEventThrottle={16}
			automaticallyAdjustKeyboardInsets={keyboard}
			keyboardShouldPersistTaps={keyboard ? "handled" : undefined}
			keyboardDismissMode={keyboard ? "interactive" : undefined}
			contentContainerStyle={{ paddingTop, paddingBottom }}
			refreshControl={
				refresh ? (
					<RefreshControl
						refreshing={refresh.refreshing}
						onRefresh={refresh.onRefresh}
						// The spinner sits on the ink above a hero, on the page otherwise.
						tintColor={hasHero ? colors.onDark : colors.textMuted}
					/>
				) : undefined
			}
		>
			{hasHero ? <View style={styles.overscroll} /> : null}
			{hasHero ? (
				<HeroScroll.Provider value={scrollY}>{hero}</HeroScroll.Provider>
			) : null}
			{body}
		</Animated.ScrollView>
	);
	if (!ownDock) return page;
	return (
		<View style={base.screen}>
			{page}
			{ownDock}
		</View>
	);
}

const styles = StyleSheet.create({
	// Ink above the hero, so pulling down (pull to refresh) never shows the
	// light page background behind white status-bar text.
	overscroll: {
		position: "absolute",
		top: -1000,
		left: 0,
		right: 0,
		height: 1000,
		backgroundColor: colors.ink,
	},
	fill: { flex: 1 },
	body: {
		paddingHorizontal: space.screen,
		paddingTop: space.md,
		gap: space.rowGap,
	},
});
