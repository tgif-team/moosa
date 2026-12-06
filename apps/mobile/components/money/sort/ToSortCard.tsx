import type { Money } from "@moosa/shared";
import { Pressable, StyleSheet, View } from "react-native";
import { Card, Icon, Text } from "@/components/ui";
import { sortCopy } from "@/lib/sort-core";
import { colors, radius, space } from "@/lib/theme";

/**
 * "7 to sort" above the tiles (#317): how many payments Moosa still needs a
 * word on, what they add up to, and the way in. Once some are filed it
 * counts them ("3 of 7 sorted"); when none are left it says so.
 */
export function ToSortCard({
	count,
	done,
	total,
	people,
	open,
	onPress,
}: {
	count: number;
	done: number;
	total: Money | null;
	people: number;
	/** The to-sort list is the one showing. */
	open: boolean;
	onPress: () => void;
}) {
	if (count === 0 && done === 0) return null;
	if (count === 0)
		return (
			<Card style={styles.done} accessibilityRole="summary">
				<View style={styles.tick}>
					<Icon
						name="checkmark"
						size={14}
						weight="bold"
						color={colors.onDark}
					/>
				</View>
				<View style={styles.flex}>
					<Text variant="amount">{sortCopy.allDone}</Text>
					<Text variant="label">{sortCopy.allDoneLine}</Text>
				</View>
			</Card>
		);
	const all = count + done;
	const line = sortCopy.cardLine(total, people);
	return (
		<Pressable
			onPress={onPress}
			accessibilityRole="button"
			accessibilityState={{ selected: open }}
			accessibilityLabel={`${sortCopy.cardTitle(count)}, ${line}. ${sortCopy.cardAction}`}
			style={({ pressed }) => pressed && styles.pressed}
		>
			<Card variant="highlight" style={styles.card}>
				<View style={styles.top}>
					<View style={styles.flex}>
						<Text variant="title">{sortCopy.cardTitle(count)}</Text>
						<Text variant="label" tone="default">
							{done > 0 ? `${sortCopy.progress(done, all)} · ${line}` : line}
						</Text>
					</View>
					{open ? null : (
						<View style={styles.action}>
							<Text variant="amount" tone="onDark">
								{sortCopy.cardAction}
							</Text>
						</View>
					)}
				</View>
				{done > 0 ? (
					<View style={styles.track}>
						<View
							style={[
								styles.fill,
								{ width: `${Math.round((done / all) * 100)}%` },
							]}
						/>
					</View>
				) : (
					<Text variant="label" tone="default">
						{sortCopy.cardHint}
					</Text>
				)}
			</Card>
		</Pressable>
	);
}

const styles = StyleSheet.create({
	card: { gap: space.md, padding: space.lg },
	top: { flexDirection: "row", alignItems: "center", gap: space.md },
	flex: { flex: 1, gap: 2 },
	action: {
		minHeight: 40,
		justifyContent: "center",
		paddingHorizontal: space.lg,
		borderRadius: radius.pill,
		backgroundColor: colors.text,
	},
	track: {
		height: 6,
		borderRadius: 3,
		backgroundColor: "rgba(11, 10, 26, 0.12)",
		overflow: "hidden",
	},
	fill: { height: 6, borderRadius: 3, backgroundColor: colors.text },
	done: {
		flexDirection: "row",
		alignItems: "center",
		gap: space.md,
		padding: space.lg,
	},
	tick: {
		width: 28,
		height: 28,
		borderRadius: 14,
		alignItems: "center",
		justifyContent: "center",
		backgroundColor: colors.text,
	},
	pressed: { opacity: 0.8 },
});
