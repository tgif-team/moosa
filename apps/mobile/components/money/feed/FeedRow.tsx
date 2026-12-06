import type { FeedItem } from "@moosa/shared";
import { memo } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { MerchantMark, OnDark, Text } from "@/components/ui";
import { IN_GREEN } from "@/lib/categories";
import { splitMoney } from "@/lib/display";
import { tap } from "@/lib/haptics";
import { colors, radius, space } from "@/lib/theme";

const MINUS = "−";

/** "22:36, Food delivery": when, then what. */
export function rowLine(item: FeedItem): string {
	const parts = [item.time, item.detail ?? (item.person ? "Person" : null)];
	if (item.cash) parts.push("Cash");
	return parts.filter(Boolean).join(", ") || "Sometime this day";
}

// One transaction in the thread (#267): the mark, the name, when and what,
// and the amount, money in in green with a plus. Holding it shows the
// balance right after it in the hero (#270, D3).
export const FeedRow = memo(function FeedRow({
	item,
	first,
	last,
	onOpen,
	onHold,
	onRelease,
	inset = true,
}: {
	/** Off inside a sheet that already has its own side padding. */
	inset?: boolean;
	item: FeedItem;
	first: boolean;
	last: boolean;
	onOpen: (item: FeedItem) => void;
	onHold: (item: FeedItem) => void;
	onRelease: () => void;
}) {
	const { value, unit } = splitMoney(item.money);
	const incoming = item.kind === "in";
	return (
		// A white row, so its text stays ink even on dark glass.
		<OnDark.Provider value={false}>
			<View style={inset && styles.outer}>
				<Pressable
					onPress={() => onOpen(item)}
					onLongPress={() => {
						if (!item.balanceAfter) return;
						tap();
						onHold(item);
					}}
					onPressOut={onRelease}
					delayLongPress={280}
					accessibilityRole="button"
					accessibilityLabel={`${item.title}, ${incoming ? "plus" : "minus"} ${value} ${unit}, ${rowLine(item)}`}
					accessibilityHint="Opens the details. Hold to see your balance after it."
					style={({ pressed }) => [
						styles.row,
						first && styles.first,
						last && styles.last,
						pressed && styles.pressed,
					]}
				>
					<MerchantMark
						logo={item.logo}
						initials={item.initials}
						category={item.category}
						kind={item.kind}
						person={item.person}
					/>
					<View style={styles.middle}>
						<Text variant="amount" numberOfLines={1}>
							{item.title}
						</Text>
						<Text variant="label" numberOfLines={1}>
							{rowLine(item)}
						</Text>
					</View>
					<Text
						variant="amount"
						style={[
							styles.amount,
							incoming && styles.in,
							item.cash && styles.cash,
						]}
					>
						{`${incoming ? "+" : MINUS}${value}`}
						<Text variant="amount" style={styles.unit}>
							{` ${unit}`}
						</Text>
					</Text>
					{!last ? <View style={styles.rule} /> : null}
				</Pressable>
			</View>
		</OnDark.Provider>
	);
});

const styles = StyleSheet.create({
	outer: { paddingHorizontal: space.screen },
	row: {
		flexDirection: "row",
		alignItems: "center",
		gap: space.md,
		backgroundColor: colors.surface,
		paddingHorizontal: 14,
		paddingVertical: 11,
	},
	first: { borderTopLeftRadius: radius.md, borderTopRightRadius: radius.md },
	last: {
		borderBottomLeftRadius: radius.md,
		borderBottomRightRadius: radius.md,
	},
	pressed: { backgroundColor: colors.surfaceAlt },
	middle: { flex: 1, gap: 2 },
	amount: { fontVariant: ["tabular-nums"] },
	in: { color: IN_GREEN },
	cash: { color: colors.textMuted },
	unit: { color: colors.textFaint },
	rule: {
		position: "absolute",
		left: 14 + 42 + space.md,
		right: 0,
		bottom: 0,
		height: StyleSheet.hairlineWidth,
		backgroundColor: colors.line,
	},
});
