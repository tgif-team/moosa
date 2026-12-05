import { type Href, useRouter } from "expo-router";
import { ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ProgressDots } from "@/components/onboarding/ProgressDots";
import { Button, Card, Hero, Logo, Tag, Text } from "@/components/ui";
import { GOAL_WORDS_PATH, signedOutProgress } from "@/lib/onboarding/flow";
import { base, HERO_HEIGHT, space } from "@/lib/theme";

// The first screen a signed-out user sees (#12): the promise first, then
// the goal words, then sign-up. Progress starts part-filled: this is step 1 of the flow.
const VALUES = [
	{ tag: "Goals", line: "Set a goal in your own words" },
	{ tag: "Why", line: "See why you spent, not just what" },
	{ tag: "Pause", line: "A short pause before impulse buys" },
] as const;

export default function Welcome() {
	const router = useRouter();
	const insets = useSafeAreaInsets();
	const step = signedOutProgress("welcome");

	return (
		<View style={base.screen}>
			<Hero height={HERO_HEIGHT}>
				<View style={styles.hero}>
					<ProgressDots {...step} />
					<Logo variant="wordmark" onDark size={40} />
					<Text variant="stat" tone="onDark" accessibilityRole="header">
						Your daily money score, built around your life.
					</Text>
					<Text variant="body" tone="onDarkMuted">
						We'll learn you for about a week first.
					</Text>
				</View>
			</Hero>
			<ScrollView
				style={styles.values}
				contentContainerStyle={styles.valuesContent}
				showsVerticalScrollIndicator={false}
			>
				{VALUES.map((v) => (
					<Card key={v.tag} style={styles.value}>
						<View style={styles.tag}>
							<Tag label={v.tag} variant="soft" />
						</View>
						<Text variant="body" style={styles.line}>
							{v.line}
						</Text>
					</Card>
				))}
			</ScrollView>
			<View style={[styles.body, { paddingBottom: insets.bottom + space.xxl }]}>
				<Text variant="body" tone="muted" style={styles.center}>
					A few quick questions, about a minute. No guilt, no judgement.
				</Text>
				<Button
					label="Get started"
					onPress={() => router.push(GOAL_WORDS_PATH as Href)}
				/>
				<Button
					variant="ghost"
					label="I already have an account"
					onPress={() => router.push("/login")}
				/>
			</View>
		</View>
	);
}

const styles = StyleSheet.create({
	hero: { flex: 1, justifyContent: "flex-end", gap: space.lg },
	values: { flex: 1 },
	valuesContent: {
		paddingHorizontal: space.screen,
		paddingTop: space.xl,
		gap: space.rowGap,
	},
	value: { flexDirection: "row", alignItems: "center", gap: space.md },
	tag: { width: 64, alignItems: "flex-start" },
	line: { flex: 1 },
	body: {
		paddingTop: space.md,
		paddingHorizontal: space.screen,
		gap: space.sm,
	},
	center: { textAlign: "center", marginBottom: space.md },
});
