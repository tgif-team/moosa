import { StyleSheet, View } from "react-native";
import { BigNumber } from "./BigNumber";
import { Text } from "./Text";

export type StatProps = {
	label: string;
	value: string;
	unit?: string;
	onDark?: boolean;
	/** "right" for the last stat of a pair that mirrors a two-sided bar. */
	align?: "left" | "right";
};

// One fact as a small label over its number. Stats sit in a row and take
// equal shares, so a long amount shrinks itself and not its neighbours.
export function Stat({
	label,
	value,
	unit,
	onDark = false,
	align = "left",
}: StatProps) {
	return (
		<View style={[styles.stat, align === "right" && styles.right]}>
			<Text
				variant="label"
				tone={onDark ? "onDarkMuted" : "muted"}
				numberOfLines={1}
			>
				{label}
			</Text>
			<BigNumber size="stat" value={value} unit={unit} onDark={onDark} />
		</View>
	);
}

const styles = StyleSheet.create({
	stat: { flex: 1, gap: 2 },
	right: { alignItems: "flex-end" },
});
