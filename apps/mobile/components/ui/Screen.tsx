import { useFocusEffect } from "expo-router";
import { type ReactNode, useCallback } from "react";
import {
	RefreshControl,
	ScrollView,
	StatusBar,
	StyleSheet,
	View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { base, colors, space, TAB_BAR_HEIGHT } from "@/lib/theme";

export type ScreenProps = {
	hero?: ReactNode;
	children: ReactNode;
	scroll?: boolean;
	tabBar?: boolean;
	/** Pull to refresh. Only applies when the screen scrolls. */
	refresh?: { refreshing: boolean; onRefresh: () => void };
};

export function Screen({
	hero,
	children,
	scroll = true,
	tabBar = true,
	refresh,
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
	const paddingBottom = tabBar
		? TAB_BAR_HEIGHT + insets.bottom + space.lg
		: insets.bottom + space.lg;
	const paddingTop = hasHero ? 0 : insets.top;
	const body = <View style={styles.body}>{children}</View>;

	if (!scroll) {
		return (
			<View style={[base.screen, { paddingTop, paddingBottom }]}>
				{hero}
				{body}
			</View>
		);
	}
	return (
		<ScrollView
			style={base.screen}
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
			{hero}
			{body}
		</ScrollView>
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
	body: {
		paddingHorizontal: space.screen,
		paddingTop: space.md,
		gap: space.rowGap,
	},
});
