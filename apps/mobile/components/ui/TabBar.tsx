import { Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { base, colors, space, TAB_BAR_HEIGHT } from "@/lib/theme";
import { Text } from "./Text";

// Typed structurally so it fits expo-router's <Tabs tabBar={...}> without
// importing its navigation types directly. Extra props it passes are ignored.
export type TabBarProps = {
	state: { index: number; routes: { key: string; name: string }[] };
	descriptors: Record<string, { options: { title?: string } }>;
	navigateToTab: (routeKey: string) => void;
};

export function TabBar({ state, descriptors, navigateToTab }: TabBarProps) {
	const insets = useSafeAreaInsets();
	return (
		<View
			pointerEvents="box-none"
			style={[styles.wrap, { bottom: insets.bottom + space.sm }]}
		>
			<View accessibilityRole="tablist" style={[base.pill, styles.bar]}>
				{state.routes.map((route, i) => {
					const active = i === state.index;
					const title = descriptors[route.key]?.options.title ?? route.name;
					return (
						<Pressable
							key={route.key}
							accessibilityRole="tab"
							accessibilityState={{ selected: active }}
							onPress={() => {
								if (!active) navigateToTab(route.key);
							}}
							style={({ pressed }) => [
								base.pill,
								styles.item,
								active && styles.activeItem,
								pressed && styles.pressed,
							]}
						>
							<Text
								variant="label"
								tone={active ? "default" : "onDark"}
								numberOfLines={1}
								// The bar has a fixed height: let the label grow a little, not
								// until it is cut off.
								maxFontSizeMultiplier={1.3}
								style={!active && styles.inactive}
							>
								{title}
							</Text>
						</Pressable>
					);
				})}
			</View>
		</View>
	);
}

const styles = StyleSheet.create({
	wrap: { position: "absolute", left: 0, right: 0, alignItems: "center" },
	bar: {
		height: TAB_BAR_HEIGHT,
		flexDirection: "row",
		alignItems: "center",
		paddingHorizontal: space.md,
		backgroundColor: colors.text,
		shadowColor: colors.ink,
		shadowOpacity: 0.25,
		shadowRadius: 16,
		shadowOffset: { width: 0, height: 6 },
		elevation: 8,
	},
	item: {
		paddingHorizontal: space.lg,
		paddingVertical: space.sm,
		justifyContent: "center",
	},
	activeItem: { backgroundColor: colors.onDark },
	inactive: { opacity: 0.6 },
	pressed: { opacity: 0.7 },
});
