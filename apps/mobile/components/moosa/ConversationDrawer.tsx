import { useEffect, useState } from "react";
import {
	Alert,
	Pressable,
	ScrollView,
	StyleSheet,
	useWindowDimensions,
	View,
} from "react-native";
import Animated, {
	useAnimatedStyle,
	useSharedValue,
	withTiming,
} from "react-native-reanimated";
import { Icon, type IconName, Text } from "@/components/ui";
import { SwipeRow } from "@/components/ui/SwipeRow";
import {
	type Conversation,
	grouped,
	KEPT_LINE,
	listTime,
} from "@/lib/conversations";
import { tap } from "@/lib/haptics";
import { timing, useReduceMotion } from "@/lib/motion";
import { colors, radius, space } from "@/lib/theme";

// The conversations list (#263), a drawer from the left over the open
// conversation, like ChatGPT's. "From Moosa" (nudges, Pause notes, habit
// questions) is pinned on top; your conversations follow, newest first, in
// day groups. Swipe one left to delete it; Undo stays for a few seconds.

const ICONS: Record<string, IconName> = {
	today: "sun.max",
	money: "creditcard",
	goals: "flag",
	days: "calendar",
	purchase: "bag",
	pauses: "pause.circle",
	week: "chart.bar",
	day: "calendar.day.timeline.left",
};

export function ConversationDrawer({
	open,
	onClose,
	conversations,
	current,
	notesOpen,
	onPick,
	onNotes,
	onDelete,
	onDeleteAll,
	undo,
}: {
	open: boolean;
	onClose: () => void;
	conversations: Conversation[];
	current: string | null;
	notesOpen: boolean;
	onPick: (id: string) => void;
	onNotes: () => void;
	onDelete: (id: string) => void;
	onDeleteAll: () => void;
	/** The Undo bar while a delete waits. */
	undo: { label: string; onUndo: () => void } | null;
}) {
	const reduced = useReduceMotion();
	const { width } = useWindowDimensions();
	const panel = Math.min(width * 0.86, 380);
	const shown = useSharedValue(0);
	const [mounted, setMounted] = useState(open);
	const [swiped, setSwiped] = useState<string | null>(null);

	useEffect(() => {
		if (open) setMounted(true);
		shown.set(
			withTiming(open ? 1 : 0, open ? timing.enter : timing.leave, (done) => {
				"worklet";
				if (done && !open) {
					// unmounted from the JS side below
				}
			}),
		);
		if (!open) {
			const t = setTimeout(() => setMounted(false), 180);
			return () => clearTimeout(t);
		}
	}, [open, shown]);

	const scrim = useAnimatedStyle(() => ({ opacity: shown.get() * 0.55 }));
	const slide = useAnimatedStyle(() =>
		reduced
			? { opacity: shown.get() }
			: { transform: [{ translateX: (shown.get() - 1) * panel }] },
	);

	if (!mounted) return null;
	const now = Date.now();
	const groups = grouped(conversations, now);

	return (
		<View
			style={StyleSheet.absoluteFill}
			pointerEvents={open ? "auto" : "none"}
		>
			<Animated.View style={[StyleSheet.absoluteFill, styles.scrim, scrim]}>
				<Pressable
					style={StyleSheet.absoluteFill}
					accessibilityRole="button"
					accessibilityLabel="Close conversations"
					onPress={onClose}
				/>
			</Animated.View>
			<Animated.View
				style={[styles.panel, { width: panel }, slide]}
				accessibilityViewIsModal
				onAccessibilityEscape={onClose}
			>
				<ScrollView
					contentContainerStyle={styles.list}
					showsVerticalScrollIndicator={false}
				>
					<Text
						variant="title"
						tone="onDark"
						accessibilityRole="header"
						style={styles.heading}
					>
						Conversations
					</Text>
					<Row
						icon="sparkles"
						title="From Moosa"
						subtitle="Nudges, Pause notes and questions Moosa asked you"
						selected={notesOpen}
						onPress={onNotes}
					/>
					{groups.length === 0 ? (
						<Text variant="body" tone="onDarkMuted" style={styles.empty}>
							Your conversations will show up here. Each one starts fresh, so
							Moosa only reads the one you're in.
						</Text>
					) : (
						groups.map((g) => (
							<View key={g.group} style={styles.group}>
								<Text variant="label" style={[styles.faint, styles.groupLabel]}>
									{g.group}
								</Text>
								{g.items.map((c) => (
									<SwipeRow
										key={c.id}
										id={c.id}
										open={swiped}
										onOpen={setSwiped}
										onAction={() => onDelete(c.id)}
									>
										<Row
											icon={(c.screen && ICONS[c.screen]) || "bubble.left"}
											title={c.title ?? "New conversation"}
											subtitle={c.preview ?? undefined}
											time={listTime(c.lastAt, now)}
											selected={!notesOpen && c.id === current}
											onPress={() => {
												if (swiped) return setSwiped(null);
												onPick(c.id);
											}}
										/>
									</SwipeRow>
								))}
							</View>
						))
					)}
					<View style={styles.footer}>
						<Text variant="label" style={styles.faint}>
							{KEPT_LINE}
						</Text>
						{conversations.length > 0 ? (
							<Pressable
								accessibilityRole="button"
								hitSlop={8}
								onPress={() =>
									Alert.alert(
										"Delete all conversations?",
										"Every conversation and Moosa's answers in them are removed for good. From Moosa stays.",
										[
											{ text: "Cancel", style: "cancel" },
											{
												text: "Delete all",
												style: "destructive",
												onPress: onDeleteAll,
											},
										],
									)
								}
								style={({ pressed }) => pressed && styles.pressed}
							>
								<Text variant="amount" style={styles.danger}>
									Delete all conversations
								</Text>
							</Pressable>
						) : null}
					</View>
				</ScrollView>
				{undo ? (
					<View style={styles.undo} accessibilityLiveRegion="polite">
						<Text variant="amount" tone="onDark" style={styles.undoText}>
							{undo.label}
						</Text>
						<Pressable
							accessibilityRole="button"
							hitSlop={12}
							onPress={() => {
								tap();
								undo.onUndo();
							}}
						>
							<Text variant="amount" tone="onDark" style={styles.undoAction}>
								Undo
							</Text>
						</Pressable>
					</View>
				) : null}
			</Animated.View>
		</View>
	);
}

function Row({
	icon,
	title,
	subtitle,
	time,
	selected,
	onPress,
}: {
	icon: IconName;
	title: string;
	subtitle?: string;
	time?: string;
	selected: boolean;
	onPress: () => void;
}) {
	return (
		<Pressable
			accessibilityRole="button"
			accessibilityState={{ selected }}
			accessibilityLabel={[title, time, subtitle].filter(Boolean).join(", ")}
			onPress={onPress}
			style={({ pressed }) => [
				styles.row,
				selected && styles.selected,
				pressed && styles.rowPressed,
			]}
		>
			<View style={styles.icon}>
				<Icon
					name={icon}
					size={15}
					weight="semibold"
					color={colors.onDarkMuted}
				/>
			</View>
			<View style={styles.text}>
				<View style={styles.top}>
					<Text
						variant="amount"
						tone="onDark"
						numberOfLines={1}
						style={styles.title}
					>
						{title}
					</Text>
					{time ? (
						<Text variant="label" style={styles.faint}>
							{time}
						</Text>
					) : null}
				</View>
				{subtitle ? (
					<Text variant="label" tone="onDarkMuted" numberOfLines={1}>
						{subtitle}
					</Text>
				) : null}
			</View>
		</Pressable>
	);
}

const ROW_BG = "#141826";

const styles = StyleSheet.create({
	scrim: { backgroundColor: colors.ink },
	panel: {
		position: "absolute",
		top: 0,
		bottom: 0,
		left: 0,
		backgroundColor: ROW_BG,
		borderTopRightRadius: radius.lg,
		borderBottomRightRadius: radius.lg,
		borderRightWidth: StyleSheet.hairlineWidth,
		borderColor: colors.onDarkLine,
		overflow: "hidden",
	},
	list: {
		paddingHorizontal: space.md,
		paddingTop: space.lg,
		paddingBottom: space.huge * 2,
		gap: space.xs,
	},
	heading: { paddingHorizontal: space.sm, marginBottom: space.sm },
	group: { gap: 2, marginTop: space.md },
	groupLabel: { paddingHorizontal: space.sm, marginBottom: space.xs },
	empty: { paddingHorizontal: space.sm, marginTop: space.lg },
	row: {
		flexDirection: "row",
		alignItems: "center",
		gap: space.md,
		minHeight: 56,
		paddingHorizontal: space.sm,
		paddingVertical: space.sm,
		borderRadius: radius.md,
		backgroundColor: ROW_BG,
	},
	selected: { backgroundColor: "#232838" },
	rowPressed: { backgroundColor: "#1C2130" },
	icon: {
		width: 32,
		height: 32,
		borderRadius: 16,
		alignItems: "center",
		justifyContent: "center",
		backgroundColor: colors.onDarkTrack,
	},
	text: { flex: 1, gap: 2 },
	top: { flexDirection: "row", alignItems: "baseline", gap: space.sm },
	title: { flex: 1 },
	footer: {
		gap: space.md,
		paddingHorizontal: space.sm,
		marginTop: space.xxl,
	},
	pressed: { opacity: 0.6 },
	faint: { color: colors.onDarkFaint },
	danger: { color: colors.dangerOnDark },
	undo: {
		position: "absolute",
		left: space.md,
		right: space.md,
		bottom: space.xl,
		flexDirection: "row",
		alignItems: "center",
		gap: space.md,
		paddingHorizontal: space.lg,
		minHeight: 48,
		borderRadius: radius.pill,
		backgroundColor: "#2A3043",
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: colors.onDarkLine,
	},
	undoText: { flex: 1 },
	undoAction: { fontWeight: "700" },
});
