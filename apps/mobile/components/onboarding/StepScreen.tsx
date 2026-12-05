import { useFocusEffect } from "expo-router";
import { type ReactNode, useCallback } from "react";
import {
	Keyboard,
	Pressable,
	ScrollView,
	StatusBar,
	StyleSheet,
	View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Button, Hero, Text } from "@/components/ui";
import { base, space } from "@/lib/theme";
import { useFieldScroller, useKeyboardHeight } from "./keyboard";
import { ProgressDots } from "./ProgressDots";
import { ScrollIntoViewContext } from "./ScrollContext";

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
	/** Left out on a screen where tapping a row is the answer (a list to pick from). */
	primary?: {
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
// pinned at the bottom. While the keyboard is up the hero folds to its top bar
// and the footer keeps only the primary button, right above the keyboard.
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
	const keyboard = useKeyboardHeight();
	const typing = keyboard > 0;
	const scroller = useFieldScroller(keyboard);
	const right = corner ?? (onSkip ? { label: "Skip", onPress: onSkip } : null);

	return (
		<ScrollIntoViewContext.Provider value={scroller.scrollIntoView}>
			{/* A tap anywhere outside a field or button puts the keyboard away.
			    A plain responder only while typing: a Pressable here stopped the
			    body from scrolling when a drag started on a card. */}
			<View
				accessible={false}
				onStartShouldSetResponder={() => typing}
				onResponderTerminationRequest={() => true}
				onResponderRelease={() => Keyboard.dismiss()}
				style={[base.screen, { paddingBottom: keyboard }]}
			>
				<Hero height={0}>
					<View style={[styles.top, typing && styles.topCompact]}>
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
					{/* While typing, the hero shrinks to its top bar so the field has room. */}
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
							{why ? (
								<Text variant="body" tone="onDarkMuted">
									{why}
								</Text>
							) : null}
							{heroExtra}
						</>
					)}
				</Hero>
				<ScrollView
					ref={scroller.ref}
					{...scroller.props}
					style={styles.flex}
					contentContainerStyle={styles.body}
					keyboardShouldPersistTaps="handled"
					keyboardDismissMode="on-drag"
				>
					{children}
				</ScrollView>
				<View
					style={[
						styles.bottom,
						{ paddingBottom: typing ? space.sm : insets.bottom + space.md },
					]}
				>
					{typing ? null : notice}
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
					{primary ? (
						<Button
							label={primary.label}
							onPress={primary.onPress}
							disabled={primary.disabled}
							loading={primary.loading}
						/>
					) : null}
					{secondary && !typing ? (
						<Button
							variant="ghost"
							label={secondary.label}
							onPress={secondary.onPress}
						/>
					) : null}
				</View>
			</View>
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
	// The hero keeps its own bottom padding; pull the compact bar a little tighter.
	topCompact: { marginBottom: -space.md },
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
