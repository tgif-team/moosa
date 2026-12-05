import { useFocusEffect } from "expo-router";
import {
	type ComponentRef,
	type ReactNode,
	useCallback,
	useEffect,
	useRef,
	useState,
} from "react";
import {
	Keyboard,
	KeyboardAvoidingView,
	Platform,
	Pressable,
	ScrollView,
	StatusBar,
	StyleSheet,
	View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Button, Hero, Text } from "@/components/ui";
import { base, space } from "@/lib/theme";
import { ProgressDots } from "./ProgressDots";
import { type ScrollIntoView, ScrollIntoViewContext } from "./ScrollContext";

export type StepScreenProps = {
	/** The one question, in the hero. */
	title: string;
	/** One line under the question: why it is asked, or what happens next. */
	why?: string;
	progress?: { current: number; total: number } | null;
	onBack?: () => void;
	/** Shows a visible "Skip" in the hero's top-right corner. */
	onSkip?: () => void;
	/** Replaces "Skip" in the corner, e.g. "Sign out" on the first step. */
	corner?: { label: string; onPress: () => void };
	primary: {
		label: string;
		onPress: () => void;
		disabled?: boolean;
		loading?: boolean;
	};
	/** A quiet second action under the primary button. */
	secondary?: { label: string; onPress: () => void };
	/** A save or call that failed: shown right above the primary button. */
	error?: string | null;
	/** A short message that belongs with the buttons (e.g. a confirmation). */
	notice?: ReactNode;
	/** Extra hero content under the question (the learning bar on done). */
	heroExtra?: ReactNode;
	children?: ReactNode;
};

// The frame every onboarding question uses: a compact night hero with Back,
// progress and Skip; the answers on the light body; and the primary button
// pinned at the bottom, where it rises above the keyboard.
export function StepScreen({
	title,
	why,
	progress,
	onBack,
	onSkip,
	corner,
	primary,
	secondary,
	error,
	notice,
	heroExtra,
	children,
}: StepScreenProps) {
	const insets = useSafeAreaInsets();
	useFocusEffect(
		useCallback(() => {
			StatusBar.setBarStyle("light-content", true);
		}, []),
	);
	const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
	const [keyboard, setKeyboard] = useState(0);
	useEffect(() => {
		const ios = Platform.OS === "ios";
		const show = Keyboard.addListener(
			ios ? "keyboardWillShow" : "keyboardDidShow",
			(e) => setKeyboard(e.endCoordinates.height),
		);
		const hide = Keyboard.addListener(
			ios ? "keyboardWillHide" : "keyboardDidHide",
			() => setKeyboard(0),
		);
		return () => {
			show.remove();
			hide.remove();
		};
	}, []);
	// The scroll view already ends above the keyboard and the pinned button, so
	// a focused field only needs scrolling to the top part of what is visible.
	const scrollIntoView = useCallback<ScrollIntoView>((input) => {
		setTimeout(() => {
			const inner = scrollRef.current?.getInnerViewRef();
			if (!inner || !input.current) return;
			input.current.measureLayout(
				inner,
				(_x, y) =>
					scrollRef.current?.scrollTo({
						y: Math.max(0, y - space.xl),
						animated: true,
					}),
				() => {},
			);
		}, 300);
	}, []);
	const right = corner ?? (onSkip ? { label: "Skip", onPress: onSkip } : null);

	return (
		<ScrollIntoViewContext.Provider value={scrollIntoView}>
			<KeyboardAvoidingView
				style={base.screen}
				behavior={Platform.OS === "ios" ? "padding" : undefined}
			>
				<Hero height={0}>
					<View style={styles.top}>
						<View style={styles.side}>
							{onBack ? <HeroLink label="Back" onPress={onBack} /> : null}
						</View>
						{progress ? <ProgressDots {...progress} /> : null}
						<View style={[styles.side, styles.end]}>
							{right ? (
								<HeroLink label={right.label} onPress={right.onPress} />
							) : null}
						</View>
					</View>
					<Text
						variant="stat"
						tone="onDark"
						accessibilityRole="header"
						style={styles.title}
					>
						{title}
					</Text>
					{why ? (
						<Text variant="body" tone="onDarkMuted">
							{why}
						</Text>
					) : null}
					{heroExtra}
				</Hero>
				<ScrollView
					ref={scrollRef}
					style={styles.flex}
					// Room to scroll the last field up to the top while the keyboard is open.
					contentContainerStyle={[
						styles.body,
						keyboard > 0 && { paddingBottom: space.xxl + keyboard },
					]}
					keyboardShouldPersistTaps="handled"
					keyboardDismissMode="interactive"
				>
					{children}
				</ScrollView>
				<View
					style={[styles.bottom, { paddingBottom: insets.bottom + space.md }]}
				>
					{notice}
					{error ? (
						<Text
							variant="body"
							tone="danger"
							accessibilityLiveRegion="polite"
							style={styles.center}
						>
							{error}
						</Text>
					) : null}
					<Button
						label={primary.label}
						onPress={primary.onPress}
						disabled={primary.disabled}
						loading={primary.loading}
					/>
					{secondary ? (
						<Button
							variant="ghost"
							label={secondary.label}
							onPress={secondary.onPress}
						/>
					) : null}
				</View>
			</KeyboardAvoidingView>
		</ScrollIntoViewContext.Provider>
	);
}

function HeroLink({ label, onPress }: { label: string; onPress: () => void }) {
	return (
		<Pressable
			accessibilityRole="button"
			accessibilityLabel={label}
			onPress={onPress}
			hitSlop={8}
			style={({ pressed }) => [styles.link, pressed && styles.pressed]}
		>
			<Text variant="amount" tone="onDarkMuted">
				{label}
			</Text>
		</Pressable>
	);
}

const styles = StyleSheet.create({
	flex: { flex: 1 },
	top: {
		flexDirection: "row",
		alignItems: "center",
		justifyContent: "space-between",
		minHeight: 44,
	},
	side: { width: 88, flexDirection: "row" },
	end: { justifyContent: "flex-end" },
	link: { minHeight: 44, justifyContent: "center" },
	pressed: { opacity: 0.6 },
	title: { marginTop: space.xl, marginBottom: space.xs },
	body: {
		paddingHorizontal: space.screen,
		paddingTop: space.xl,
		paddingBottom: space.xxl,
		gap: space.md,
	},
	bottom: {
		paddingHorizontal: space.screen,
		paddingTop: space.md,
		gap: space.xs,
	},
	center: { textAlign: "center" },
});
