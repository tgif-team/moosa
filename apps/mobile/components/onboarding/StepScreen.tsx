import type { ReactNode } from "react";
import {
	Keyboard,
	Pressable,
	ScrollView,
	StyleSheet,
	View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
	Button,
	Hero,
	type HeroScene,
	Icon,
	type IconName,
	Logo,
	OnDark,
	Text,
} from "@/components/ui";
import { colors, radius, space } from "@/lib/theme";
import { HeroError } from "./HeroError";
import { useFieldScroller, useKeyboardHeight } from "./keyboard";
import { ProgressDots } from "./ProgressDots";
import { ScrollIntoViewContext } from "./ScrollContext";

export type StepScreenProps = {
	/** The one question, large. */
	title: string;
	/** One line under the question: why it is asked, or what happens next. */
	why?: string;
	progress?: { current: number; total: number } | null;
	onBack?: () => void;
	/** Shows a visible "Skip" in the top bar's right corner. */
	onSkip?: () => void;
	/** Left out on a screen where tapping a row is the answer (a list to pick from). */
	primary?: {
		label: string;
		onPress: () => void;
		disabled?: boolean;
		loading?: boolean;
	};
	/** A quiet second action under the primary button. */
	secondary?: {
		label: string;
		onPress: () => void;
		loading?: boolean;
		disabled?: boolean;
	};
	/** A save or call that failed: shown right above the primary button. */
	error?: string | null;
	/** A short message that belongs with the buttons (e.g. a confirmation). */
	notice?: ReactNode;
	/** Which composition of the night sky this step draws (see Hero). */
	scene?: HeroScene;
	/**
	 * The title, the why and the icon or visual sit in the middle of the
	 * screen, centred: for a step that asks one thing (connect, done).
	 */
	centered?: boolean;
	/** Centred layout: an SF Symbol in a round tile above the title. */
	icon?: IconName;
	/** Centred layout: drawn above the title in place of the icon. */
	visual?: ReactNode;
	/** Leaves the wordmark out of the top bar (done shows its own logo). */
	hideLogo?: boolean;
	children?: ReactNode;
};

// The frame every onboarding question uses: the night sky fills the whole
// screen, with Back and the wordmark top left, Skip top right, the question
// large, the answers under it, and the progress and buttons at the bottom.
// While the keyboard is up the question and the progress fold away and the
// footer keeps only the primary button, right above the keyboard.
export function StepScreen({
	title,
	why,
	progress,
	onBack,
	onSkip,
	primary,
	secondary,
	error,
	notice,
	scene = 0,
	centered = false,
	icon,
	visual,
	hideLogo = false,
	children,
}: StepScreenProps) {
	const insets = useSafeAreaInsets();
	const keyboard = useKeyboardHeight();
	const typing = keyboard > 0;
	const scroller = useFieldScroller(keyboard);
	const align = centered ? styles.centerText : null;
	const art =
		visual ??
		(icon ? (
			<View style={styles.tile}>
				<Icon name={icon} size={40} color={colors.onDark} />
			</View>
		) : null);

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
				style={styles.flex}
			>
				<Hero fill scene={scene}>
					<OnDark.Provider value>
						<View style={[styles.frame, { paddingBottom: keyboard }]}>
							<TopBar onBack={onBack} onSkip={onSkip} hideLogo={hideLogo} />
							<ScrollView
								ref={scroller.ref}
								{...scroller.props}
								style={styles.scroll}
								contentContainerStyle={[
									styles.body,
									centered && styles.bodyCentered,
									typing && styles.bodyTyping,
								]}
								keyboardShouldPersistTaps="handled"
								keyboardDismissMode="on-drag"
							>
								{/* While typing, the question folds away so the field has room. */}
								{typing ? null : (
									<View style={centered ? styles.group : styles.head}>
										{centered && art ? (
											<View style={styles.art}>{art}</View>
										) : null}
										<Text
											variant="display"
											tone="onDark"
											accessibilityRole="header"
											style={align}
										>
											{title}
										</Text>
										{why ? (
											<Text
												variant="body"
												tone="onDarkMuted"
												style={[styles.why, align]}
											>
												{why}
											</Text>
										) : null}
									</View>
								)}
								{children}
							</ScrollView>
							<View
								style={[
									styles.footer,
									{
										paddingBottom: typing ? space.sm : insets.bottom + space.md,
									},
								]}
							>
								{progress && !typing ? (
									<View style={styles.dots}>
										<ProgressDots {...progress} />
									</View>
								) : null}
								{typing ? null : notice}
								{error ? <HeroError message={error} /> : null}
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
										loading={secondary.loading}
										disabled={secondary.disabled}
									/>
								) : null}
							</View>
						</View>
					</OnDark.Provider>
				</Hero>
			</View>
		</ScrollIntoViewContext.Provider>
	);
}

/**
 * The top of every onboarding and sign-in screen: a round Back when there is
 * somewhere to go, the wordmark, and "Skip" on the right when it is offered.
 */
export function TopBar({
	onBack,
	onSkip,
	hideLogo = false,
}: {
	onBack?: () => void;
	onSkip?: () => void;
	hideLogo?: boolean;
}) {
	return (
		<View style={styles.top}>
			<View style={styles.lead}>
				{onBack ? (
					<Pressable
						accessibilityRole="button"
						accessibilityLabel="Back"
						onPress={onBack}
						style={({ pressed }) => [styles.back, pressed && styles.pressed]}
					>
						<View style={styles.backCircle}>
							<Icon
								name="chevron.left"
								size={16}
								weight="semibold"
								color={colors.onDark}
							/>
						</View>
					</Pressable>
				) : null}
				{hideLogo ? null : <Logo variant="wordmark" onDark size={24} />}
			</View>
			{onSkip ? <HeroLink label="Skip" onPress={onSkip} /> : null}
		</View>
	);
}

export function HeroLink({
	label,
	onPress,
}: {
	label: string;
	onPress: () => void;
}) {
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

// The round Back: a 36pt circle inside a 44pt target, pulled left by the
// difference so the circle itself sits on the screen margin.
const TOUCH = 44;
const BACK = 36;

const styles = StyleSheet.create({
	flex: { flex: 1 },
	// The hero keeps room under its content for its rounded form; here the
	// frame reaches the bottom edge and the footer sets its own spacing above
	// the home indicator or the keyboard.
	frame: { flex: 1, marginBottom: -space.xxl },
	top: {
		flexDirection: "row",
		alignItems: "center",
		justifyContent: "space-between",
		minHeight: TOUCH,
	},
	lead: { flexDirection: "row", alignItems: "center", gap: space.sm },
	back: {
		width: TOUCH,
		height: TOUCH,
		marginLeft: -(TOUCH - BACK) / 2,
		alignItems: "center",
		justifyContent: "center",
	},
	backCircle: {
		width: BACK,
		height: BACK,
		borderRadius: radius.pill,
		alignItems: "center",
		justifyContent: "center",
		backgroundColor: colors.onDarkTrack,
	},
	link: { minHeight: TOUCH, justifyContent: "center" },
	pressed: { opacity: 0.6 },
	// The answers scroll edge to edge; the column keeps the screen margin.
	scroll: { flex: 1, marginHorizontal: -space.screen },
	body: {
		paddingHorizontal: space.screen,
		paddingBottom: space.xxl,
		gap: space.md,
	},
	// Centred between the bar and the footer; the bottom padding lifts it a
	// little above the exact middle, where the eye puts the centre.
	bodyCentered: { flexGrow: 1, justifyContent: "center" },
	bodyTyping: { paddingTop: space.md },
	// The question sits lower than the bar, with more room above than below.
	head: { marginTop: space.xxxl, marginBottom: space.md },
	group: { marginBottom: space.md },
	art: { alignItems: "center", marginBottom: space.xxl },
	tile: {
		width: 88,
		height: 88,
		borderRadius: radius.pill,
		alignItems: "center",
		justifyContent: "center",
		backgroundColor: colors.onDarkTrack,
	},
	why: { marginTop: space.sm },
	centerText: { textAlign: "center" },
	footer: { paddingTop: space.md, gap: space.xs },
	dots: { alignItems: "center", marginBottom: space.sm },
});
