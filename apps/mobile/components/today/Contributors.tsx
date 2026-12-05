import type { ScoreTier, TodayResponse } from "@moosa/shared";
import { useRouter } from "expo-router";
import { Pressable, StyleSheet, View } from "react-native";
import { Card, Icon, ScoreBar, Tag, Text } from "@/components/ui";
import {
	biggestPull,
	contributorLabel,
	keepAmountsTogether,
	scoreFraction,
	tierTone,
} from "@/lib/display";
import { colors, space } from "@/lib/theme";
import { breakdownCopy, breakdownTags } from "@/lib/today-copy";
import type { DaySelection } from "@/lib/week";

// The four contributors, in their fixed order, so the score explains itself.
// Each is one line: label, number, a bar and the start of its reason. The one
// that moved the day most carries a tag. A row opens its glass panel with the
// full reason and the purchases behind it. One with no data that day is not
// counted, says so instead of showing zero, and does not open.
export function Contributors({
	contributors,
	tier,
	day,
}: {
	contributors: TodayResponse["contributors"];
	/** The day's tier: every bar on the card takes its one gradient. */
	tier: ScoreTier | null;
	day: DaySelection;
}) {
	const router = useRouter();
	const pull = biggestPull(contributors);
	const tone = tier ? tierTone(tier.key) : undefined;
	return (
		<Card style={styles.card}>
			{contributors.map((c) => {
				const label = contributorLabel(c.key);
				const counted = c.value !== null;
				const tag = pull?.key === c.key ? breakdownTags[pull.direction] : null;
				const reason = keepAmountsTogether(c.reason);
				return (
					<Pressable
						key={c.key}
						disabled={!counted}
						onPress={() =>
							router.push({
								pathname: "/contributor/[key]",
								params: { key: c.key, day },
							})
						}
						accessibilityRole={counted ? "button" : undefined}
						accessibilityLabel={[
							label,
							counted ? String(c.value) : breakdownCopy.notCounted,
							tag,
							reason,
						]
							.filter(Boolean)
							.join(", ")}
						// Stand-in press feedback until the motion kit's press scale (#104).
						style={({ pressed }) => [styles.item, pressed && styles.pressed]}
					>
						<View style={styles.head}>
							<View style={styles.name}>
								<Text variant="amount" numberOfLines={1} style={styles.shrink}>
									{label}
								</Text>
								{tag ? <Tag label={tag} /> : null}
							</View>
							<View style={styles.end}>
								<Text variant="amount" tone={counted ? "default" : "muted"}>
									{c.value ?? breakdownCopy.notCounted}
								</Text>
								{counted ? (
									<Icon
										name="chevron.right"
										size={13}
										weight="semibold"
										color={colors.textFaint}
									/>
								) : null}
							</View>
						</View>
						{c.value === null ? null : (
							<ScoreBar value={scoreFraction(c.value)} tone={tone} />
						)}
						<Text variant="label" numberOfLines={1}>
							{reason}
						</Text>
					</Pressable>
				);
			})}
		</Card>
	);
}

const styles = StyleSheet.create({
	card: { gap: space.xl },
	item: { gap: space.sm },
	pressed: { opacity: 0.7 },
	head: {
		flexDirection: "row",
		alignItems: "center",
		justifyContent: "space-between",
		gap: space.md,
		minHeight: 22,
	},
	name: {
		flexDirection: "row",
		alignItems: "center",
		gap: space.sm,
		flexShrink: 1,
	},
	shrink: { flexShrink: 1 },
	end: { flexDirection: "row", alignItems: "center", gap: space.sm },
});
