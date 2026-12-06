import { useCanGoBack, useRouter } from "expo-router";
import type { ReactNode } from "react";
import { Keyboard, Pressable, ScrollView, StyleSheet } from "react-native";
import Animated, { useAnimatedStyle } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Hero, OnDark, Text } from "@/components/ui";
import { space } from "@/lib/theme";
import { Fold } from "./Fold";
import { useKeyboardFold } from "./keyboard";
import { ScrollIntoViewContext } from "./ScrollContext";
import { TopBar } from "./StepScreen";

// The frame for sign-up and log-in, drawn like the onboarding steps: the night
// sky fills the screen, Back and the wordmark top left, the title large, the
// fields and buttons on the dark. Logic stays in the screens. While the
// keyboard is up the title folds away so the focused field stays in view,
// with the same motion as the onboarding steps (useKeyboardFold).
export function AuthFrame({
	title,
	subtitle,
	children,
}: {
	title: string;
	subtitle?: string;
	children: ReactNode;
}) {
	const insets = useSafeAreaInsets();
	const router = useRouter();
	const canGoBack = useCanGoBack();
	const keyboard = useKeyboardFold();
	const { lift, scroller } = keyboard;
	const frameStyle = useAnimatedStyle(() => ({ paddingBottom: lift.get() }));
	return (
		<ScrollIntoViewContext.Provider value={scroller.scrollIntoView}>
			<Pressable
				accessible={false}
				onPress={Keyboard.dismiss}
				style={styles.flex}
			>
				<Hero fill scene={1}>
					<OnDark.Provider value>
						<Animated.View style={[styles.frame, frameStyle]}>
							<TopBar onBack={canGoBack ? () => router.back() : undefined} />
							<ScrollView
								ref={scroller.ref}
								{...scroller.props}
								style={styles.scroll}
								contentContainerStyle={[
									styles.body,
									// The same while typing: if this room changed with the
									// keyboard, a form scrolled to its end would jump.
									{ paddingBottom: insets.bottom + space.xxl },
								]}
								keyboardShouldPersistTaps="handled"
								keyboardDismissMode="on-drag"
							>
								<Fold fold={keyboard} style={styles.head}>
									<Text
										variant="displayLarge"
										tone="onDark"
										accessibilityRole="header"
									>
										{title}
									</Text>
									{subtitle ? (
										<Text
											variant="body"
											tone="onDarkMuted"
											style={styles.subtitle}
										>
											{subtitle}
										</Text>
									) : null}
								</Fold>
								{children}
							</ScrollView>
						</Animated.View>
					</OnDark.Provider>
				</Hero>
			</Pressable>
		</ScrollIntoViewContext.Provider>
	);
}

const styles = StyleSheet.create({
	flex: { flex: 1 },
	// As in StepScreen: the frame reaches the bottom edge, past the hero's own
	// bottom room, so the fields scroll all the way down.
	frame: { flex: 1, marginBottom: -space.xxl },
	scroll: { flex: 1, marginHorizontal: -space.screen },
	body: { paddingHorizontal: space.screen, gap: space.md },
	// Padding, not margin: the space folds away with the title, and the
	// body's gap then keeps the first field just under the bar.
	head: { paddingTop: space.xxxl, paddingBottom: space.md },
	subtitle: { marginTop: space.sm },
});
