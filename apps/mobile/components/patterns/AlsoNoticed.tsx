import type { Goal, Pattern } from "@moosa/shared";
import { Pressable, StyleSheet, View } from "react-native";
import { ScoreBar, Section, Text } from "@/components/ui";
import {
	type PatternState,
	patternCount,
	patternFraction,
	patternState,
	patternTitle,
} from "@/lib/patterns";
import { base, space } from "@/lib/theme";
import { Chevron } from "./Chevron";

function standing(p: Pattern, state: PatternState): string {
	if (state === "covered") return "Has a goal";
	const { value, unit } = patternCount(p);
	return `${value} ${unit}`;
}

// The other patterns, one quiet line each: its name, then where it stands.
// Muted on purpose, so they never compete with the days and the question of
// the pattern above. A tap brings that one to the top of the tab.
export function AlsoNoticed({
	patterns,
	goals,
	onChoose,
}: {
	patterns: Pattern[];
	goals: readonly Goal[];
	onChoose: (id: string) => void;
}) {
	if (patterns.length === 0) return null;
	return (
		<Section title="Also noticed">
			{patterns.map((p) => {
				const title = patternTitle(p);
				const covered = patternState(p, goals) === "covered";
				const state = standing(p, covered ? "covered" : "open");
				return (
					<Pressable
						key={p.id}
						accessibilityRole="button"
						accessibilityLabel={`${title}, ${state}`}
						accessibilityHint="Shows this pattern"
						onPress={() => onChoose(p.id)}
						style={({ pressed }) => [
							base.card,
							base.row,
							styles.row,
							pressed && styles.pressed,
						]}
					>
						<Text
							variant="amount"
							tone="muted"
							numberOfLines={2}
							style={styles.name}
						>
							{title}
						</Text>
						{/* Its own count as a small bar under the words (#96), so the
						    rows differ by more than their names. A pattern with a
						    goal has nothing to count. The row speaks for both. */}
						<View style={styles.count}>
							<Text variant="label">{state}</Text>
							{covered ? null : <ScoreBar value={patternFraction(p)} />}
						</View>
						<Chevron />
					</Pressable>
				);
			})}
		</Section>
	);
}

const styles = StyleSheet.create({
	row: { gap: space.md },
	name: { flex: 1 },
	// One width for every row, so the bars compare.
	count: { width: 96, gap: space.xs },
	pressed: { opacity: 0.8 },
});
