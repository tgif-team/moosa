import { useRouter } from "expo-router";
import { StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ProgressDots } from "@/components/onboarding/ProgressDots";
import { Button, Hero, Logo, Text } from "@/components/ui";
import { progress } from "@/lib/onboarding/flow";
import { base, HERO_HEIGHT, space } from "@/lib/theme";

// The first screen a signed-out user sees (#12): the promise first, then
// sign-up. Progress starts part-filled: this is step 1 of the flow.
export default function Welcome() {
	const router = useRouter();
	const insets = useSafeAreaInsets();
	const first = progress("goal");
	const total = first?.total ?? 6;

	return (
		<View style={base.screen}>
			<Hero height={HERO_HEIGHT}>
				<View style={styles.hero}>
					<ProgressDots current={1} total={total} />
					<Logo variant="wordmark" onDark size={40} />
					<Text variant="stat" tone="onDark" accessibilityRole="header">
						Your daily money score, built around your life.
					</Text>
					<Text variant="body" tone="onDarkMuted">
						We'll learn you for about a week first.
					</Text>
				</View>
			</Hero>
			<View style={[styles.body, { paddingBottom: insets.bottom + space.xxl }]}>
				<Text variant="body" tone="muted" style={styles.center}>
					A few quick questions, about a minute. No guilt, no judgement.
				</Text>
				<Button label="Get started" onPress={() => router.push("/register")} />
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
	body: {
		flex: 1,
		justifyContent: "flex-end",
		paddingHorizontal: space.screen,
		gap: space.sm,
	},
	center: { textAlign: "center", marginBottom: space.md },
});
