import { StyleSheet, View } from "react-native";
import { Text } from "@/components/ui";
import { colors, radius, space } from "@/lib/theme";

export type ProgressDotsProps = { current: number; total: number };

// "1 of 4" on the hero: done steps are soft white dots, the current one a wider
// white pill, the rest faint. The words sit beside it for clarity.
export function ProgressDots({ current, total }: ProgressDotsProps) {
	return (
		<View
			accessible
			accessibilityRole="progressbar"
			accessibilityLabel={`Step ${current} of ${total}`}
			accessibilityValue={{ min: 1, max: total, now: current }}
			style={styles.wrap}
		>
			<View style={styles.dots}>
				{Array.from({ length: total }, (_, i) => {
					const n = i + 1;
					return (
						<View
							// biome-ignore lint/suspicious/noArrayIndexKey: fixed-length list
							key={i}
							style={[
								styles.dot,
								n < current && styles.done,
								n === current && styles.current,
							]}
						/>
					);
				})}
			</View>
			<Text variant="label" tone="onDarkMuted">
				{`${current} of ${total}`}
			</Text>
		</View>
	);
}

const DOT = 6;

const styles = StyleSheet.create({
	wrap: { flexDirection: "row", alignItems: "center", gap: space.sm },
	dots: { flexDirection: "row", alignItems: "center", gap: 5 },
	dot: {
		width: DOT,
		height: DOT,
		borderRadius: radius.pill,
		backgroundColor: colors.onDarkLine,
	},
	done: { backgroundColor: colors.onDarkMuted },
	current: { width: DOT * 3, backgroundColor: colors.onDark },
});
