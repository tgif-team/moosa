import { useFocusEffect } from "expo-router";
import {
	type ComponentRef,
	type ReactNode,
	type RefObject,
	useCallback,
	useEffect,
	useMemo,
	useRef,
} from "react";
import {
	Animated,
	RefreshControl,
	type ScrollView,
	StatusBar,
	StyleSheet,
	View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useReduceMotion } from "@/lib/motion";
import { base, colors, space, TAB_BAR_HEIGHT } from "@/lib/theme";
import { HeroScroll } from "./Hero";

export type ScreenProps = {
	hero?: ReactNode;
	children: ReactNode;
	scroll?: boolean;
	tabBar?: boolean;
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
	refresh,
	keyboard = false,
	scrollRef,
}: ScreenProps) {
	const insets = useSafeAreaInsets();
	const hasHero = hero !== undefined && hero !== null;
	// Set the bar style whenever this screen gains focus, so a light bar from
	// a hero screen doesn't leak onto a pushed screen without one.
	useFocusEffect(
		useCallback(() => {
			StatusBar.setBarStyle(hasHero ? "light-content" : "dark-content", true);
		}, [hasHero]),
	);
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
	const paddingBottom = tabBar
		? TAB_BAR_HEIGHT + insets.bottom + space.lg
		: insets.bottom + space.lg;
	const paddingTop = hasHero ? 0 : insets.top;
	const body = (
		<View style={[styles.body, !scroll && styles.fill]}>{children}</View>
	);

	if (!scroll) {
		return (
			<View style={[base.screen, { paddingTop, paddingBottom }]}>
				{hero}
				{body}
			</View>
		);
	}
	return (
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
