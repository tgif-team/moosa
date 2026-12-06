import { Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { tap } from "@/lib/haptics";
import {
	type MoosaScreen,
	type MoosaViewing,
	useCurrentViewing,
} from "@/lib/moosa-context";
import { base, colors, space, TAB_BAR_HEIGHT } from "@/lib/theme";
import { Icon, type IconName } from "./Icon";
import { MoosaButton } from "./MoosaButton";
import { MoosaStrip } from "./MoosaStrip";
import { Text } from "./Text";

// Typed structurally so it fits expo-router's <Tabs tabBar={...}> without
// importing its navigation types directly. Extra props it passes are ignored.
export type TabBarProps = {
	state: { index: number; routes: { key: string; name: string }[] };
	descriptors: Record<
		string,
		{ options: { title?: string; tabBarAccessibilityLabel?: string } }
	>;
	navigateToTab: (routeKey: string) => void;
};

const ICONS: Record<string, IconName> = {
	index: "sun.max",
	money: "creditcard",
	goals: "target",
	patterns: "calendar",
};

// What Moosa knows on each tab, unless the tab's screen says more (a day).
const TAB_CONTEXT: Record<
	string,
	{ viewing: MoosaViewing; accepts: MoosaScreen[] }
> = {
	index: {
		viewing: { screen: "today", label: "Today" },
		accepts: ["today", "day"],
	},
	money: {
		viewing: { screen: "money", label: "Your money" },
		accepts: ["money"],
	},
	goals: {
		viewing: { screen: "goals", label: "Your goals" },
		accepts: ["goals"],
	},
	patterns: {
		viewing: { screen: "days", label: "Your days" },
		accepts: ["days"],
	},
};

// The dock (#236): a strip at the bottom of every tab, under the page, never
// over it. The black pill holds the tabs; the Moosa button sits to its right,
// the same corner as on every opened screen.
export function TabBar({ state, descriptors, navigateToTab }: TabBarProps) {
	const insets = useSafeAreaInsets();
	const tab = TAB_CONTEXT[state.routes[state.index]?.name ?? ""];
	const now = useCurrentViewing();
	// What the tab is about: its screen's own context, or the tab's default.
	const viewing =
		tab && now && tab.accepts.includes(now.screen)
			? now
			: (tab?.viewing ?? null);
	return (
		<View
			style={[
				styles.dock,
				{ paddingBottom: Math.max(insets.bottom - space.sm, 0) + space.sm },
			]}
		>
			{/* Today already has Moosa's own line in the page (#237): no second
			    one in the dock there. */}
			<MoosaStrip
				viewing={state.routes[state.index]?.name === "index" ? null : viewing}
			/>
			<View style={styles.row}>
				<View accessibilityRole="tablist" style={[base.pill, styles.bar]}>
					{state.routes.map((route, i) => {
						const active = i === state.index;
						const title = descriptors[route.key]?.options.title ?? route.name;
						const color = active ? colors.text : colors.onDarkFaint;
						return (
							<Pressable
								key={route.key}
								accessibilityRole="tab"
								accessibilityLabel={title}
								accessibilityState={{ selected: active }}
								onPress={() => {
									if (active) return;
									tap();
									navigateToTab(route.key);
								}}
								style={({ pressed }) => [
									styles.item,
									active && styles.activeItem,
									pressed && !active && styles.pressed,
								]}
							>
								{ICONS[route.name] ? (
									<Icon
										name={ICONS[route.name]}
										size={18}
										weight={active ? "semibold" : "medium"}
										color={color}
									/>
								) : null}
								<Text
									variant="tag"
									numberOfLines={1}
									// The bar has a fixed height: let the label grow a little, not
									// until it is cut off.
									maxFontSizeMultiplier={1.2}
									style={{ color }}
								>
									{title}
								</Text>
							</Pressable>
						);
					})}
				</View>
				<MoosaButton tab={tab} />
			</View>
		</View>
	);
}

const ITEM_RADIUS = (TAB_BAR_HEIGHT - space.sm * 2) / 2;

const styles = StyleSheet.create({
	dock: {
		gap: space.sm,
		paddingTop: space.sm,
		paddingHorizontal: space.screen,
		backgroundColor: colors.bg,
	},
	row: { flexDirection: "row", alignItems: "center", gap: space.md },
	bar: {
		flex: 1,
		height: TAB_BAR_HEIGHT,
		flexDirection: "row",
		alignItems: "center",
		paddingHorizontal: space.sm,
		backgroundColor: colors.text,
		shadowColor: colors.ink,
		shadowOpacity: 0.25,
		shadowRadius: 16,
		shadowOffset: { width: 0, height: 6 },
		elevation: 8,
	},
	item: {
		flex: 1,
		height: TAB_BAR_HEIGHT - space.sm * 2,
		borderRadius: ITEM_RADIUS,
		alignItems: "center",
		justifyContent: "center",
		gap: 2,
	},
	activeItem: { backgroundColor: colors.onDark },
	pressed: { opacity: 0.7 },
});
