import { useCanGoBack, useRouter } from "expo-router";
import type { ReactNode } from "react";
import {
	KeyboardAvoidingView,
	Platform,
	Pressable,
	ScrollView,
	StyleSheet,
	View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Hero, Logo, Text } from "@/components/ui";
import { base, space } from "@/lib/theme";

// The frame for sign-up and log-in: a short night hero with the logo and a
// title, the fields on the light body. Logic stays in the screens.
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
	return (
		<KeyboardAvoidingView
			style={base.screen}
			behavior={Platform.OS === "ios" ? "padding" : undefined}
		>
			<Hero height={0}>
				<View style={styles.top}>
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
			</Hero>
			<ScrollView
				contentContainerStyle={[
					styles.body,
					{ paddingBottom: insets.bottom + space.xxl },
				]}
				keyboardShouldPersistTaps="handled"
				keyboardDismissMode="on-drag"
			>
				{children}
			</ScrollView>
		</KeyboardAvoidingView>
	);
}

const styles = StyleSheet.create({
	top: {
		flexDirection: "row",
		alignItems: "center",
		justifyContent: "space-between",
		minHeight: 44,
	},
	link: { minHeight: 44, justifyContent: "center" },
	title: { marginTop: space.xl, marginBottom: space.xs },
	body: {
		paddingHorizontal: space.screen,
		paddingTop: space.xl,
		gap: space.md,
	},
});
