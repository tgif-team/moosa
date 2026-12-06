import { StyleSheet, View } from "react-native";
import { useOnDark } from "@/components/ui";
import { colors, radius } from "@/lib/theme";

const DOT = 8;

/**
 * One dot per occasion, oldest first: filled where it happened, an empty
 * ring where it did not. The screen reader hears the count, not the dots.
 */
export function StreakDots({ occasions }: { occasions: boolean[] }) {
	const dark = useOnDark();
	if (occasions.length === 0) return null;
	const happened = occasions.filter(Boolean).length;
	const on = dark ? colors.lilac : colors.violet;
	const off = dark ? colors.onDarkLine : colors.line;
	return (
		<View
			accessible
			accessibilityRole="text"
			accessibilityLabel={`${happened} of the last ${occasions.length}`}
			style={styles.row}
		>
			{occasions.map((hit, i) => (
				<View
					// biome-ignore lint/suspicious/noArrayIndexKey: dots never reorder
					key={i}
					style={[
						styles.dot,
						hit
							? { backgroundColor: on }
							: { borderColor: off, borderWidth: 1.5 },
					]}
				/>
			))}
		</View>
	);
}

const styles = StyleSheet.create({
	row: { flexDirection: "row", gap: 5, alignItems: "center" },
	dot: { width: DOT, height: DOT, borderRadius: radius.pill },
});
