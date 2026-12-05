import { type Href, useRouter } from "expo-router";
import { StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { HeroLink } from "@/components/onboarding/StepScreen";
import { Button, Hero, Logo, OnDark, Text } from "@/components/ui";
import { GOAL_WORDS_PATH } from "@/lib/onboarding/flow";
import { base, space } from "@/lib/theme";

// The first screen a signed-out user sees (#12): one full-screen hero with the
// promise, one white button, and a quiet way in for people who have an account.
export default function Welcome() {
	const router = useRouter();
	const insets = useSafeAreaInsets();

	return (
		<View style={base.screen}>
			<Hero fill>
				<OnDark.Provider value>
					<View style={styles.hero}>
						<View style={styles.top}>
							<Logo variant="wordmark" onDark size={28} />
							<View style={styles.login}>
								<HeroLink
									label="Log in"
									onPress={() => router.push("/login")}
								/>
							</View>
						</View>
						<View style={styles.lower}>
							<View style={styles.copy}>
								<Text variant="figure" tone="onDark" accessibilityRole="header">
									Money that fits your day, no guilt.
								</Text>
								<Text variant="body" tone="onDarkMuted">
									Moosa learns why you spend, and steps in gently before a habit
									repeats.
								</Text>
							</View>
							<View style={[styles.bottom, { paddingBottom: insets.bottom }]}>
								<Button
									label="Get started"
									onPress={() => router.push(GOAL_WORDS_PATH as Href)}
								/>
								<Text variant="label" tone="onDarkMuted" style={styles.center}>
									Takes about a minute
								</Text>
							</View>
						</View>
					</View>
				</OnDark.Provider>
			</Hero>
		</View>
	);
}

const styles = StyleSheet.create({
	hero: { flex: 1, justifyContent: "space-between" },
	top: {
		flexDirection: "row",
		alignItems: "center",
		justifyContent: "space-between",
		minHeight: 44,
	},
	// The link's own padding keeps its text on the screen margin.
	login: { marginRight: -space.md, paddingHorizontal: space.md },
	lower: { gap: space.xxxl },
	copy: { gap: space.lg },
	bottom: { gap: space.md },
	center: { textAlign: "center" },
});
