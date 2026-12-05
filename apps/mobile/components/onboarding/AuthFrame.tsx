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
import { Hero, Logo, Text } from "@/components/ui";
import { base, space } from "@/lib/theme";
import { useFieldScroller, useKeyboardHeight } from "./keyboard";
import { ScrollIntoViewContext } from "./ScrollContext";

// The frame for sign-up and log-in: a short night hero with the logo and a
// title, the fields on the light body. Logic stays in the screens. While the
// keyboard is up the hero folds to its top bar so the focused field stays in view.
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
				style={[base.screen, { paddingBottom: keyboard }]}
			>
				<Hero height={0}>
					<View style={[styles.top, typing && styles.topCompact]}>
						{canGoBack ? (
							<Pressable
								accessibilityRole="button"
								accessibilityLabel="Back"
								onPress={() => router.back()}
								hitSlop={8}
								style={styles.link}
							>
								<Text variant="amount" tone="onDarkMuted">
									Back
								</Text>
							</Pressable>
						) : (
							<View />
						)}
						<Logo onDark size={28} />
					</View>
					{typing ? null : (
						<>
							<Text
								variant="stat"
								tone="onDark"
								accessibilityRole="header"
								style={styles.title}
							>
								{title}
							</Text>
							{subtitle ? (
								<Text variant="body" tone="onDarkMuted">
									{subtitle}
								</Text>
							) : null}
						</>
					)}
				</Hero>
				<ScrollView
					ref={scroller.ref}
					{...scroller.props}
					contentContainerStyle={[
						styles.body,
						{ paddingBottom: (typing ? 0 : insets.bottom) + space.xxl },
					]}
					keyboardShouldPersistTaps="handled"
					keyboardDismissMode="on-drag"
				>
					{children}
				</ScrollView>
			</Pressable>
		</ScrollIntoViewContext.Provider>
	);
}

const styles = StyleSheet.create({
	top: {
		flexDirection: "row",
		alignItems: "center",
		justifyContent: "space-between",
		minHeight: 44,
	},
	topCompact: { marginBottom: -space.md },
	link: { minHeight: 44, justifyContent: "center" },
	title: { marginTop: space.xl, marginBottom: space.xs },
	body: {
		paddingHorizontal: space.screen,
		paddingTop: space.xl,
		gap: space.md,
	},
});
