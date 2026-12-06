import { Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { settled, tap } from "@/lib/haptics";
import {
	currentViewing,
	type MoosaScreen,
	type MoosaViewing,
	openMoosa,
	useCurrentViewing,
} from "@/lib/moosa-context";
import { colors, space, TAB_BAR_HEIGHT } from "@/lib/theme";
import { SPARK } from "./glass";
import { Icon } from "./Icon";
import { MoosaStrip } from "./MoosaStrip";

// The way to Moosa, bottom right on every screen (#236): a round button in
// the lilac to peach of your own messages, the same spark the chat uses. It
// opens Moosa knowing the screen behind it (lib/moosa-context).
// On a tab, `tab` says what the tab is and which contexts its screen may
// set: a context left over from a screen you came back from never leaks in.
export function MoosaButton({
	tab,
}: {
	tab?: { viewing: MoosaViewing; accepts: MoosaScreen[] };
}) {
	const open = (fresh: boolean) => {
		const now = currentViewing();
		if (!tab) openMoosa(undefined, undefined, fresh);
		else
			openMoosa(
				now && tab.accepts.includes(now.screen) ? now : tab.viewing,
				undefined,
				fresh,
			);
	};
	return (
		<Pressable
			accessibilityRole="button"
			accessibilityLabel="Ask Moosa"
			accessibilityHint="Opens Moosa about what's on this screen. Touch and hold for a new conversation."
			accessibilityActions={[{ name: "longpress", label: "New conversation" }]}
			onAccessibilityAction={(e) => {
				if (e.nativeEvent.actionName === "longpress") open(true);
			}}
			onPress={() => {
				tap();
				open(false);
			}}
			// #263: touch and hold starts a new conversation about this screen.
			onLongPress={() => {
				settled();
				open(true);
			}}
			delayLongPress={350}
			style={({ pressed }) => [styles.button, pressed && styles.pressed]}
		>
			<Icon name="sparkles" size={24} weight="semibold" color={colors.text} />
		</Pressable>
	);
}

// The strip at the bottom of an opened screen: only the Moosa button, in the
// same place as on the tabs. It sits under the page, never over it.
export function Dock() {
	const insets = useSafeAreaInsets();
	const viewing = useCurrentViewing();
	return (
		<View
			style={[
				styles.dock,
				{ paddingBottom: Math.max(insets.bottom - space.sm, 0) + space.sm },
			]}
		>
			<View style={styles.stripSlot}>
				<MoosaStrip viewing={viewing} />
			</View>
			<MoosaButton />
		</View>
	);
}

const styles = StyleSheet.create({
	button: {
		width: TAB_BAR_HEIGHT,
		height: TAB_BAR_HEIGHT,
		borderRadius: TAB_BAR_HEIGHT / 2,
		alignItems: "center",
		justifyContent: "center",
		backgroundColor: colors.lilac,
		backgroundImage: SPARK,
		shadowColor: colors.ink,
		shadowOpacity: 0.2,
		shadowRadius: 12,
		shadowOffset: { width: 0, height: 4 },
		elevation: 6,
	},
	pressed: { transform: [{ scale: 0.94 }] },
	stripSlot: { flex: 1, justifyContent: "center" },
	dock: {
		flexDirection: "row",
		alignItems: "center",
		gap: space.md,
		justifyContent: "flex-end",
		paddingTop: space.sm,
		paddingHorizontal: space.screen,
		backgroundColor: colors.bg,
	},
});
