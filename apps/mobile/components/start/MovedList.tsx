import { Pressable, StyleSheet, View } from "react-native";
import { Group, Icon, Text } from "@/components/ui";
import { type MovedRow, signed } from "@/lib/daily-start";
import { formatMoney, keepAmountsTogether } from "@/lib/display";
import { colors, space, type } from "@/lib/theme";

/**
 * What moved a day (#315): one row per part that moved it, led by its
 * biggest purchase, with its signed points against the typical day. Drawn
 * on dark (the flow and the score sheet). A row with a purchase opens it
 * when `onOpen` is given.
 */
export function MovedList({
	rows,
	onOpen,
}: {
	rows: readonly MovedRow[];
	onOpen?: (transactionId: string) => void;
}) {
	return (
		<Group>
			{rows.map((r) => {
				const open =
					onOpen && r.transactionId
						? () => onOpen(r.transactionId as string)
						: undefined;
				const words = `${signed(r.points)} points: ${r.title}${
					r.amount ? `, ${formatMoney(r.amount)}` : ""
				}. ${r.detail}`;
				return (
					<Pressable
						key={r.key}
						disabled={!open}
						onPress={open}
						accessibilityRole={open ? "button" : undefined}
						accessibilityLabel={words}
						style={({ pressed }) => [styles.row, pressed && styles.pressed]}
					>
						<Text
							style={[styles.points, r.points < 0 ? styles.down : styles.up]}
						>
							{signed(r.points)}
						</Text>
						<View style={styles.text}>
							<Text variant="amount" tone="onDark" numberOfLines={1}>
								{r.title}
							</Text>
							<Text variant="label" numberOfLines={2}>
								{keepAmountsTogether(r.detail)}
							</Text>
						</View>
						{r.amount ? (
							<Text variant="amount" tone="onDark">
								{formatMoney(r.amount)}
							</Text>
						) : null}
						{open ? (
							<Icon name="chevron.right" size={13} color={colors.onDarkFaint} />
						) : null}
					</Pressable>
				);
			})}
		</Group>
	);
}

const styles = StyleSheet.create({
	row: {
		flexDirection: "row",
		alignItems: "center",
		gap: space.md,
		paddingHorizontal: space.lg,
		paddingVertical: space.md,
		minHeight: 60,
	},
	pressed: { opacity: 0.7 },
	points: {
		...type.stat,
		width: 40,
		textAlign: "right",
	},
	// Warm for what pulled it down, cool for what lifted it: a direction,
	// never a red or green verdict.
	down: { color: colors.peach },
	up: { color: colors.ice },
	text: { flex: 1, gap: 2 },
});
