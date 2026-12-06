import { useCanGoBack, useRouter } from "expo-router";
import type { ReactNode } from "react";
import {
	Keyboard,
	Pressable,
	ScrollView,
	StyleSheet,
	View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Hero, OnDark, Text } from "@/components/ui";
import { space } from "@/lib/theme";
import { useFieldScroller, useKeyboardHeight } from "./keyboard";
import { ScrollIntoViewContext } from "./ScrollContext";
import { TopBar } from "./StepScreen";

// The frame for sign-up and log-in, drawn like the onboarding steps: the night
// sky fills the screen, Back and the wordmark top left, the title large, the
// fields and buttons on the dark. Logic stays in the screens. While the
// keyboard is up the title folds away so the focused field stays in view.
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
	const keyboard = useKeyboardHeight();
	const typing = keyboard > 0;
	const scroller = useFieldScroller(keyboard);
	return (
		<ScrollIntoViewContext.Provider value={scroller.scrollIntoView}>
			<Pressable
				accessible={false}
				onPress={Keyboard.dismiss}
				style={styles.flex}
			>
				<Hero fill scene={1}>
					<OnDark.Provider value>
						<View style={[styles.frame, { paddingBottom: keyboard }]}>
							<TopBar onBack={canGoBack ? () => router.back() : undefined} />
							<ScrollView
								ref={scroller.ref}
								{...scroller.props}
								style={styles.scroll}
								contentContainerStyle={[
									styles.body,
									{
										paddingTop: typing ? space.md : 0,
										paddingBottom: (typing ? 0 : insets.bottom) + space.xxl,
									},
								]}
								keyboardShouldPersistTaps="handled"
								keyboardDismissMode="on-drag"
							>
								{typing ? null : (
									<View style={styles.head}>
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
									</View>
								)}
								{children}
							</ScrollView>
						</View>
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
	head: { marginTop: space.xxxl, marginBottom: space.md },
	subtitle: { marginTop: space.sm },
});
