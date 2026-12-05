import type { Goal, Pattern } from "@moosa/shared";
import { Pressable, StyleSheet } from "react-native";
import { Section, Text } from "@/components/ui";
import {
	type PatternState,
	patternCount,
	patternState,
	patternTitle,
} from "@/lib/patterns";
import { base, space } from "@/lib/theme";
import { Chevron } from "./Chevron";

function standing(p: Pattern, state: PatternState): string {
	if (state === "covered") return "Has a goal";
	if (state === "unfinished") return "Goal not saved yet";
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
				const state = standing(p, patternState(p, goals));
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
						<Text variant="label">{state}</Text>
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
	pressed: { opacity: 0.8 },
});
