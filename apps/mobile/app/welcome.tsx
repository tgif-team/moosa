import { useRouter } from "expo-router";
import { StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { HeroLink } from "@/components/onboarding/StepScreen";
import { Button, Hero, Logo, OnDark, Text } from "@/components/ui";
import { base, space } from "@/lib/theme";

// The first screen a signed-out user sees (#12): one full-screen hero with the
// wordmark large in the middle, the promise and one white button at the
// bottom, and a quiet way in for people who have an account.
export default function Welcome() {
	const router = useRouter();
	const insets = useSafeAreaInsets();

	return (
		<View style={base.screen}>
			<Hero fill scene={0}>
				<OnDark.Provider value>
					{/* Pinned to the hero's four edges, so the wordmark sits in the
					    middle of the screen, whatever is above and below it. */}
					<View pointerEvents="none" style={styles.middle}>
						<Logo variant="wordmark" onDark size={56} />
					</View>
					<View style={styles.hero}>
						<View style={styles.top}>
							<View style={styles.login}>
								<HeroLink
									label="Log in"
									onPress={() => router.push("/login")}
								/>
							</View>
						</View>
						<View style={[styles.lower, { paddingBottom: insets.bottom }]}>
							<Text variant="display" tone="onDark" accessibilityRole="header">
								Money that fits your day, no guilt.
							</Text>
							<Button
								label="Get started"
								onPress={() => router.push("/register")}
							/>
						</View>
					</View>
				</OnDark.Provider>
			</Hero>
		</View>
	);
}

const styles = StyleSheet.create({
	middle: {
		position: "absolute",
		top: 0,
		right: 0,
		bottom: 0,
		left: 0,
		alignItems: "center",
		justifyContent: "center",
	},
	hero: { flex: 1, justifyContent: "space-between" },
	top: {
		flexDirection: "row",
		alignItems: "center",
		justifyContent: "flex-end",
		minHeight: 44,
	},
	// The link's own padding keeps its text on the screen margin.
	login: { marginRight: -space.md, paddingHorizontal: space.md },
	lower: { gap: space.xxxl },
});
