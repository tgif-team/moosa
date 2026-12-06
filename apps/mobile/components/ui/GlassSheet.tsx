import { BlurView } from "expo-blur";
import { useRouter } from "expo-router";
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
	Pressable,
	ScrollView,
	StyleSheet,
	useWindowDimensions,
	View,
} from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated, {
	cancelAnimation,
	Easing,
	Extrapolation,
	interpolate,
	useAnimatedStyle,
	useSharedValue,
	withSpring,
	withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { scheduleOnRN } from "react-native-worklets";
import {
	useFieldScroller,
	useKeyboardHeight,
} from "@/components/onboarding/keyboard";
import { ScrollIntoViewContext } from "@/components/onboarding/ScrollContext";
import { timing, useReduceMotion } from "@/lib/motion";
import { colors, radius, space } from "@/lib/theme";
import { DARK_GLASS, PANEL_GLASS } from "./glass";
import { Icon } from "./Icon";
import { useStatusBarStyle } from "./statusBar";
import { Text } from "./Text";
import { OnDark } from "./tone";

// Layers over the screen you came from, which stays in sight behind, blurred.
// Layers stack: each one blurs the one below.
// - "panel": a dark glass panel that slides up from the bottom, for a short
//   pop-up. Tap the blur or pull the panel's top part down to close. While
//   typing it sits just above the keyboard, its header and footer stay put,
//   and its body scrolls the focused field into view.
// - "full": the whole screen turns to dark glass (Settings, Connections, the
//   goal chat). A round close button top left; pull the top bar down to
//   close. Rows inside draw in white (see OnDark). A footer, such as a chat
//   composer, stays pinned above the keyboard.

const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);

// Where a flick would come to rest if it kept slowing down (Apple's decay).
function project(velocity: number) {
	"worklet";
	const rate = 0.998;
	return ((velocity / 1000) * rate) / (1 - rate);
}

// Pulled up past the top, the panel follows less and less.
function rubberband(overshoot: number, size: number) {
	"worklet";
	const c = 0.55;
	return (overshoot * size * c) / (size + c * Math.abs(overshoot));
}

const CLOSE = 44;

// Called from the pan worklet, so it is a plain function, not Keyboard itself.
function hideKeyboard() {
	Keyboard.dismiss();
}

export function GlassSheet({
	variant = "panel",
	header,
	title,
	footer,
	followEnd = false,
	barEnd,
	scroll: scrolls = true,
	children,
}: {
	variant?: "panel" | "full";
	/** Panel: the draggable top, under the grabber. Full: the top of the content. */
	header?: ReactNode;
	/** Full only: a title in the top bar, next to the close button. */
	title?: string;
	/** Pinned under the content, above the keyboard (a composer, a Save button). */
	footer?: ReactNode;
	/** Full only: keep the newest content in view as it grows (a chat). */
	followEnd?: boolean;
	/** Full only: a 44pt control at the right end of the top bar. */
	barEnd?: ReactNode;
	/**
	 * Full only: false hands the body its whole space unscrolled, for content
	 * that scrolls itself (Moosa's conversation loads older messages upward).
	 */
	scroll?: boolean;
	/**
	 * As a function it gets `close`, which plays the closing animation. Pass it
	 * a function to run once the layer is gone, such as opening a screen that
	 * should sit on the one behind, not under the glass.
	 */
	children?: ReactNode | ((close: (then?: () => void) => void) => ReactNode);
}) {
	const full = variant === "full";
	const router = useRouter();
	const [endWidth, setEndWidth] = useState(CLOSE);
	const insets = useSafeAreaInsets();
	const { height: screen } = useWindowDimensions();
	const reduced = useReduceMotion();
	const keyboard = useKeyboardHeight();
	const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
	// Panel: keeps a focused field inside the part of the body you can see.
	const scroller = useFieldScroller(keyboard);

	// Panel: its gap to the bottom of the window. Just above the keyboard while
	// typing, otherwise above the home indicator. The keyboard hook moves this
	// layout change in step with the keyboard.
	const bottom =
		keyboard > 0 ? keyboard + space.sm : Math.max(insets.bottom, space.sm);

	// The panel's distance below its resting place, and how far in the whole
	// overlay has faded (0 closed, 1 open). Reduce Motion keeps the fade only.
	const y = useSharedValue(reduced ? 0 : screen);
	const shown = useSharedValue(0);
	const size = useSharedValue(screen);
	const start = useSharedValue(0);
	// How far below the panel the window ends, so closing slides it fully out.
	const lift = useSharedValue(0);
	useEffect(() => {
		lift.set(full ? 0 : bottom);
	}, [full, bottom, lift]);

	const left = useRef(false);
	// What to do once the layer has left (see `close`).
	const then = useRef<(() => void) | null>(null);
	const leave = useCallback(() => {
		if (left.current) return;
		left.current = true;
		router.back();
		then.current?.();
	}, [router]);

	// biome-ignore lint/correctness/useExhaustiveDependencies: runs once, on open
	useEffect(() => {
		shown.set(withTiming(1, { ...timing.fade, duration: 250 }));
		if (!reduced) y.set(withSpring(0, { duration: 300, dampingRatio: 0.8 }));
	}, []);

	// Light status bar text over the darkened blur. The screen underneath
	// sets its own style again when it is back in front.
	useStatusBarStyle("light");

	const close = useCallback(
		(after?: () => void) => {
			then.current = after ?? null;
			// The keyboard leaves together with the layer, not after it.
			Keyboard.dismiss();
			shown.set(
				withTiming(0, timing.fade, (done) => {
					if (done) scheduleOnRN(leave);
				}),
			);
			if (!reduced)
				y.set(
					withTiming(size.get() + lift.get(), {
						duration: 220,
						easing: EASE_OUT,
					}),
				);
		},
		[leave, lift, reduced, shown, size, y],
	);

	const pan = usePanGesture({
		activeOffsetY: [-10, 10],
		failOffsetX: [-20, 20],
		onActivate: () => {
			"worklet";
			// Catch the panel where the eye last saw it, even mid-spring.
			cancelAnimation(y);
			start.set(y.get());
		},
		onUpdate: (e) => {
			"worklet";
			const next = start.get() + e.translationY;
			y.set(next >= 0 ? next : rubberband(next, size.get()));
		},
		onDeactivate: (e) => {
			"worklet";
			// Where the flick was going decides, not only how far it got.
			if (y.get() + project(e.velocityY) > size.get() * (full ? 0.25 : 0.4)) {
				scheduleOnRN(hideKeyboard);
				shown.set(withTiming(0, timing.fade));
				y.set(
					withSpring(
						size.get() + lift.get(),
						{
							duration: 300,
							dampingRatio: 1,
							velocity: e.velocityY,
							overshootClamping: true,
						},
						(done) => {
							if (done) scheduleOnRN(leave);
						},
					),
				);
			} else {
				y.set(
					withSpring(0, {
						duration: 300,
						dampingRatio: 0.8,
						velocity: e.velocityY,
					}),
				);
			}
		},
	});

	// The blur thins out as the panel is pulled away, from the same values.
	const backdrop = useAnimatedStyle(() => ({
		opacity:
			shown.get() *
			interpolate(y.get(), [0, size.get()], [1, 0], Extrapolation.CLAMP),
	}));
	const panel = useAnimatedStyle(() => ({
		opacity: reduced ? shown.get() : 1,
		transform: [{ translateY: y.get() }],
	}));

	if (full) {
		return (
			<View style={styles.root}>
				<Animated.View style={[StyleSheet.absoluteFill, backdrop]}>
					<BlurView
						intensity={60}
						tint="dark"
						style={StyleSheet.absoluteFill}
					/>
					<View style={[StyleSheet.absoluteFill, styles.darkGlass]} />
				</Animated.View>

				<Animated.View
					accessibilityViewIsModal
					onAccessibilityEscape={() => close()}
					onLayout={(e) => size.set(e.nativeEvent.layout.height)}
					style={[styles.root, { paddingTop: insets.top }, panel]}
				>
					<GestureDetector gesture={pan}>
						<View style={styles.bar}>
							{/* As wide as the end side, so the title stays centred. */}
							<View style={{ width: Math.max(CLOSE, endWidth) }}>
								<Pressable
									onPress={() => close()}
									accessibilityRole="button"
									accessibilityLabel="Close"
									style={({ pressed }) => [
										styles.close,
										pressed && styles.closePressed,
									]}
								>
									<Icon
										name="xmark"
										size={16}
										weight="semibold"
										color={colors.onDark}
									/>
								</Pressable>
							</View>
							{title ? (
								<Text
									variant="title"
									tone="onDark"
									numberOfLines={1}
									accessibilityRole="header"
									style={styles.barTitle}
								>
									{title}
								</Text>
							) : null}
							<View
								style={styles.barEndSlot}
								onLayout={(e) => setEndWidth(e.nativeEvent.layout.width)}
							>
								{barEnd ?? <View style={styles.barEnd} />}
							</View>
						</View>
					</GestureDetector>
					<OnDark.Provider value>
						{scrolls ? (
							<ScrollView
								ref={scroll}
								style={styles.root}
								contentContainerStyle={[
									styles.fullBody,
									{
										paddingBottom: footer
											? space.lg
											: insets.bottom + space.xxxl,
									},
								]}
								keyboardShouldPersistTaps="handled"
								keyboardDismissMode="interactive"
								automaticallyAdjustKeyboardInsets={!footer}
								showsVerticalScrollIndicator={false}
								onContentSizeChange={
									followEnd
										? () => scroll.current?.scrollToEnd({ animated: true })
										: undefined
								}
							>
								{header}
								{typeof children === "function" ? children(close) : children}
							</ScrollView>
						) : (
							<View style={styles.root}>
								{header}
								{typeof children === "function" ? children(close) : children}
							</View>
						)}
						{footer ? (
							<View
								style={[
									styles.footer,
									{
										paddingBottom:
											keyboard > 0
												? keyboard + space.sm
												: Math.max(insets.bottom, space.sm),
									},
								]}
							>
								{footer}
							</View>
						) : null}
					</OnDark.Provider>
				</Animated.View>
			</View>
		);
	}

	return (
		<ScrollIntoViewContext.Provider value={scroller.scrollIntoView}>
			<View style={styles.fill}>
				<Animated.View style={[StyleSheet.absoluteFill, backdrop]}>
					<BlurView
						intensity={30}
						tint="dark"
						style={StyleSheet.absoluteFill}
					/>
					<Pressable
						style={StyleSheet.absoluteFill}
						onPress={() => close()}
						accessibilityRole="button"
						accessibilityLabel="Close"
					/>
				</Animated.View>

				<Animated.View
					accessibilityViewIsModal
					onAccessibilityEscape={() => close()}
					onLayout={(e) => size.set(e.nativeEvent.layout.height)}
					style={[
						styles.panel,
						{
							// layout only: grows with its content, up to just under the
							// status bar, and never under the keyboard
							marginBottom: bottom,
							maxHeight: screen - insets.top - space.sm - bottom,
						},
						panel,
					]}
				>
					<BlurView
						intensity={80}
						tint="dark"
						style={StyleSheet.absoluteFill}
					/>
					<View style={[StyleSheet.absoluteFill, styles.panelGlass]} />
					<OnDark.Provider value>
						<GestureDetector gesture={pan}>
							<View style={styles.head}>
								<View style={styles.grabber} />
								{header}
							</View>
						</GestureDetector>
						<ScrollView
							ref={scroller.ref}
							{...scroller.props}
							style={styles.scroll}
							contentContainerStyle={[
								styles.body,
								footer ? styles.bodyAboveFooter : null,
							]}
							keyboardShouldPersistTaps="handled"
							keyboardDismissMode="interactive"
							showsVerticalScrollIndicator={false}
						>
							{typeof children === "function" ? children(close) : children}
						</ScrollView>
						{footer ? <View style={styles.panelFooter}>{footer}</View> : null}
					</OnDark.Provider>
				</Animated.View>
			</View>
		</ScrollIntoViewContext.Provider>
	);
}

const styles = StyleSheet.create({
	root: { flex: 1 },
	darkGlass: { backgroundImage: DARK_GLASS },
	bar: {
		flexDirection: "row",
		alignItems: "center",
		gap: space.md,
		paddingHorizontal: space.screen,
		paddingTop: space.sm,
		paddingBottom: space.md,
	},
	close: {
		width: CLOSE,
		height: CLOSE,
		borderRadius: CLOSE / 2,
		alignItems: "center",
		justifyContent: "center",
		backgroundColor: colors.onDarkTrack,
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: colors.onDarkLine,
	},
	closePressed: { transform: [{ scale: 0.95 }], opacity: 0.8 },
	barTitle: { flex: 1, textAlign: "center" },
	barEnd: { width: CLOSE },
	barEndSlot: { flexDirection: "row", justifyContent: "flex-end" },
	fullBody: {
		paddingHorizontal: space.screen,
		paddingTop: space.sm,
		gap: space.lg,
	},
	footer: {
		paddingHorizontal: space.screen,
		paddingTop: space.sm,
	},
	fill: { flex: 1, justifyContent: "flex-end" },
	panel: {
		marginHorizontal: space.sm,
		borderRadius: radius.lg,
		overflow: "hidden",
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: colors.onDarkLine,
	},
	panelGlass: { backgroundImage: PANEL_GLASS },
	head: {
		paddingHorizontal: space.screen,
		paddingTop: space.sm,
		paddingBottom: space.md,
		gap: space.lg,
	},
	grabber: {
		alignSelf: "center",
		width: 36,
		height: 5,
		borderRadius: radius.pill,
		backgroundColor: colors.onDarkLine,
	},
	scroll: { flexGrow: 0, flexShrink: 1 },
	body: {
		paddingHorizontal: space.screen,
		paddingBottom: space.xl,
		gap: space.lg,
	},
	bodyAboveFooter: { paddingBottom: space.md },
	panelFooter: {
		paddingHorizontal: space.screen,
		paddingTop: space.sm,
		paddingBottom: space.screen,
		gap: space.sm,
	},
});
