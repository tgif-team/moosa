import {
	COMMITMENT_REASON_LABELS,
	type CommitmentReason,
	commitmentReasons,
	type Followup,
} from "@moosa/shared";
import { type ReactNode, useCallback, useEffect, useState } from "react";
import { Pressable, StyleSheet, useWindowDimensions, View } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated, {
	Extrapolation,
	interpolate,
	useAnimatedStyle,
	useSharedValue,
	withSpring,
	withTiming,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { Card, Icon, Logo, Tag, Text } from "@/components/ui";
import { settled, tap } from "@/lib/haptics";
import { fadeIn, timing, useReduceMotion } from "@/lib/motion";
import { colors, radius, space } from "@/lib/theme";

/**
 * Moosa's step on Today as something to answer (#266). Swipe right or tick
 * "I'll try it": the words give way to a check, a success haptic, and the
 * card slides off. Swipe left or "Not for me": one tap says why, so Moosa
 * stops offering that kind of step. Benchmarks: WHOOP's coach
 * acknowledgment, a ring closing. With Reduce Motion on nothing travels:
 * the card only fades.
 */

// How far a drag must go (or a flick carry it) to count.
const COMMIT = 96;
const project = (v: number) => {
	"worklet";
	return v * 0.12;
};
// How long the answer side stays before the card leaves.
const HOLD_MS = 1300;

export type StepPhase = "ask" | "tried" | "why" | "thanks" | "skipped";

export function StepCard({
	label,
	text,
	phase,
	onPhase,
	onTry,
	onDecline,
	onDone,
}: {
	label: string;
	text: string;
	/**
	 * Held by the parent, which stays mounted: the answer moves this card to
	 * another place in the tree (it remounts), and the run must carry on.
	 */
	phase: StepPhase;
	onPhase: (phase: StepPhase) => void;
	onTry: () => void;
	onDecline: (reason?: CommitmentReason) => void;
	/** The card has left; what replaces it can come. */
	onDone: (answer: "try" | "not_for_me") => void;
}) {
	const swipe = useSwipe({
		enabled: phase === "ask",
		onRight: () => tried(),
		onLeft: () => declined(),
	});
	// The answer side stays a moment, then the card leaves. Started from the
	// phase, so a remount mid-run still ends the run.
	const { leave } = swipe;
	useEffect(() => {
		if (phase !== "tried" && phase !== "thanks" && phase !== "skipped") return;
		const way = phase === "tried" ? "right" : "left";
		const timer = setTimeout(
			() => leave(way, () => onDone(phase === "tried" ? "try" : "not_for_me")),
			phase === "skipped" ? 0 : HOLD_MS,
		);
		return () => clearTimeout(timer);
	}, [phase, leave, onDone]);

	function tried() {
		settled();
		onTry();
		onPhase("tried");
		swipe.reset();
	}
	function declined() {
		tap();
		onDecline();
		onPhase("why");
		swipe.reset();
	}
	function because(reason?: CommitmentReason) {
		tap();
		if (reason) onDecline(reason);
		onPhase(reason ? "thanks" : "skipped");
	}

	return (
		<Swipeable swipe={swipe}>
			<Card
				variant="highlight"
				style={styles.card}
				accessible={phase === "ask"}
				accessibilityLabel={
					phase === "ask" ? `Moosa, ${label.toLowerCase()}: ${text}` : undefined
				}
				accessibilityActions={
					phase === "ask"
						? [
								{ name: "activate", label: "I'll try it" },
								{ name: "decline", label: "Not for me" },
							]
						: undefined
				}
				onAccessibilityAction={(e) => {
					if (e.nativeEvent.actionName === "decline") declined();
					else tried();
				}}
			>
				<Header label={`Moosa, ${label.toLowerCase()}`} />
				{phase === "ask" ? (
					<Animated.View key="ask" entering={fadeIn} style={styles.body}>
						<Text variant="body" style={styles.step}>
							{text}
						</Text>
						<View style={styles.actions}>
							<Pill label="Not for me" onPress={declined} />
							<Pill
								label="I'll try it"
								icon="checkmark"
								strong
								onPress={tried}
							/>
						</View>
					</Animated.View>
				) : phase === "tried" ? (
					<Animated.View key="tried" entering={fadeIn} style={styles.done}>
						<Check />
						<View style={styles.grow}>
							<Text variant="body" style={styles.step}>
								You're on.
							</Text>
							<Text variant="label">Moosa will check in tomorrow.</Text>
						</View>
					</Animated.View>
				) : phase === "why" ? (
					<Animated.View key="why" entering={fadeIn} style={styles.body}>
						<Text variant="body" style={styles.step}>
							Fair enough. What's off about it?
						</Text>
						<View style={styles.chips}>
							{commitmentReasons.map((r) => (
								<Pill
									key={r}
									label={COMMITMENT_REASON_LABELS[r]}
									onPress={() => because(r)}
								/>
							))}
						</View>
						<Pressable
							accessibilityRole="button"
							onPress={() => because()}
							hitSlop={8}
							style={styles.skip}
						>
							<Text variant="label">Skip</Text>
						</Pressable>
					</Animated.View>
				) : phase === "skipped" ? null : (
					<Animated.View key="thanks" entering={fadeIn} style={styles.body}>
						<Text variant="body" style={styles.step}>
							Thanks. Moosa will try something else.
						</Text>
					</Animated.View>
				)}
			</Card>
		</Swipeable>
	);
}

/**
 * Yesterday's step, checked (#266): "Yesterday you said you'd let KFC wait
 * a day. You did: +6 on Spending rhythm." When the data couldn't tell, two
 * taps answer "Did you?". "Got it" or a swipe either way puts it away.
 */
export function FollowupCard({
	followup,
	dayWord,
	onSaid,
	onClose,
}: {
	followup: Followup;
	dayWord: string;
	onSaid: (said: "yes" | "not_this_time") => void;
	onClose: () => void;
}) {
	const [leaving, setLeaving] = useState(false);
	const swipe = useSwipe({
		enabled: !followup.ask && !leaving,
		onRight: () => done("right"),
		onLeft: () => done("left"),
	});
	function done(way: "left" | "right") {
		if (leaving) return;
		setLeaving(true);
		if (followup.outcome === "kept") settled();
		else tap();
		swipe.leave(way, onClose);
	}
	return (
		<Swipeable swipe={swipe}>
			<Card variant="highlight" style={styles.card}>
				<Header
					label={`Moosa, about ${dayWord.toLowerCase()}`}
					end={followup.gain ? <Tag label={`+${followup.gain}`} /> : undefined}
				/>
				<Animated.View
					key={followup.text}
					entering={fadeIn}
					style={styles.body}
				>
					<Text variant="body" style={styles.step}>
						{followup.text}
					</Text>
					<View style={styles.actions}>
						{followup.ask ? (
							<>
								<Pill
									label="Not this time"
									onPress={() => {
										tap();
										onSaid("not_this_time");
									}}
								/>
								<Pill
									label="Yes"
									icon="checkmark"
									strong
									onPress={() => {
										settled();
										onSaid("yes");
									}}
								/>
							</>
						) : (
							<Pill
								label="Got it"
								icon="checkmark"
								strong
								onPress={() => done("right")}
							/>
						)}
					</View>
				</Animated.View>
			</Card>
		</Swipeable>
	);
}

/** What stays after "I'll try it": one quiet line, until the follow-up. */
export function CommittedLine({ when, text }: { when: string; text: string }) {
	return (
		<Animated.View entering={fadeIn}>
			<Card style={styles.line}>
				<Check small />
				<View style={styles.grow}>
					<Text variant="label">{when}, you're trying</Text>
					<Text variant="body">{text}</Text>
				</View>
			</Card>
		</Animated.View>
	);
}

function Header({ label, end }: { label: string; end?: ReactNode }) {
	return (
		<View style={styles.header}>
			<Logo variant="mark" size={20} />
			<Text variant="label" style={styles.grow}>
				{label}
			</Text>
			{end}
		</View>
	);
}

function Pill({
	label,
	onPress,
	icon,
	strong = false,
}: {
	label: string;
	onPress: () => void;
	icon?: "checkmark";
	strong?: boolean;
}) {
	return (
		<Pressable
			accessibilityRole="button"
			accessibilityLabel={label}
			onPress={onPress}
			style={({ pressed }) => [
				styles.pill,
				strong ? styles.pillStrong : styles.pillSoft,
				pressed && styles.pressed,
			]}
		>
			{icon ? (
				<Icon
					name={icon}
					size={13}
					weight="bold"
					color={strong ? colors.onDark : colors.text}
				/>
			) : null}
			<Text
				variant="tag"
				style={strong ? styles.pillStrongText : styles.pillText}
			>
				{label}
			</Text>
		</Pressable>
	);
}

// The check grows in where the words were: the ring closing.
function Check({ small = false }: { small?: boolean }) {
	const reduced = useReduceMotion();
	const s = useSharedValue(reduced || small ? 1 : 0.6);
	useEffect(() => {
		s.set(withTiming(1, timing.enter));
	}, [s]);
	const style = useAnimatedStyle(() => ({ transform: [{ scale: s.get() }] }));
	const size = small ? 28 : 40;
	return (
		<Animated.View
			style={[
				styles.check,
				{ width: size, height: size, borderRadius: size / 2 },
				style,
			]}
		>
			<Icon
				name="checkmark"
				size={small ? 13 : 18}
				weight="bold"
				color={colors.onDark}
			/>
		</Animated.View>
	);
}

type Swipe = ReturnType<typeof useSwipe>;

/** A sideways drag that answers: past COMMIT (or flicked there) it counts. */
function useSwipe({
	enabled,
	onRight,
	onLeft,
}: {
	enabled: boolean;
	onRight: () => void;
	onLeft: () => void;
}) {
	const { width } = useWindowDimensions();
	const reduced = useReduceMotion();
	const x = useSharedValue(0);
	const shown = useSharedValue(1);
	const armed = useSharedValue(0);
	const pan = usePanGesture({
		enabled,
		activeOffsetX: [-12, 12],
		failOffsetY: [-10, 10],
		onUpdate: (e) => {
			"worklet";
			x.set(reduced ? 0 : e.translationX);
			// One light tick when a drag crosses the line, either way.
			const side =
				e.translationX > COMMIT ? 1 : e.translationX < -COMMIT ? -1 : 0;
			if (side !== armed.get()) {
				armed.set(side);
				if (side !== 0) scheduleOnRN(tap);
			}
		},
		onDeactivate: (e) => {
			"worklet";
			const end = e.translationX + project(e.velocityX);
			armed.set(0);
			if (end > COMMIT) scheduleOnRN(onRight);
			else if (end < -COMMIT) scheduleOnRN(onLeft);
			else x.set(withSpring(0, { duration: 300, dampingRatio: 1 }));
		},
	});
	const leave = useCallback(
		(way: "left" | "right", then: () => void) => {
			const done = (finished?: boolean) => {
				"worklet";
				if (finished) scheduleOnRN(then);
			};
			shown.set(withTiming(0, timing.leave, done));
			if (!reduced)
				x.set(withTiming(way === "right" ? width : -width, timing.enter));
		},
		[shown, x, reduced, width],
	);
	const card = useAnimatedStyle(() => ({
		opacity: shown.get(),
		transform: [
			{ translateX: x.get() },
			{
				rotate: `${interpolate(x.get(), [-width, width], [-8, 8], Extrapolation.CLAMP)}deg`,
			},
		],
	}));
	const right = useAnimatedStyle(() => ({
		opacity: interpolate(x.get(), [16, COMMIT], [0, 1], Extrapolation.CLAMP),
	}));
	const left = useAnimatedStyle(() => ({
		opacity: interpolate(x.get(), [-COMMIT, -16], [1, 0], Extrapolation.CLAMP),
	}));
	return {
		pan,
		card,
		right,
		left,
		reset: () => x.set(withSpring(0, { duration: 300, dampingRatio: 1 })),
		leave,
	};
}

function Swipeable({ swipe, children }: { swipe: Swipe; children: ReactNode }) {
	return (
		<View>
			{/* What a drag is about to say, under the card. */}
			<Animated.View style={[styles.hint, styles.hintRight, swipe.right]}>
				<Icon name="checkmark" size={16} weight="bold" color={colors.violet} />
				<Text variant="label" style={styles.hintText}>
					I'll try it
				</Text>
			</Animated.View>
			<Animated.View style={[styles.hint, styles.hintLeft, swipe.left]}>
				<Text variant="label">Not for me</Text>
				<Icon name="xmark" size={14} weight="bold" color={colors.textMuted} />
			</Animated.View>
			<GestureDetector gesture={swipe.pan}>
				<Animated.View style={swipe.card}>{children}</Animated.View>
			</GestureDetector>
		</View>
	);
}

const styles = StyleSheet.create({
	card: { gap: space.sm },
	body: { gap: space.md },
	step: { fontSize: 16, lineHeight: 22, fontWeight: "500" },
	header: { flexDirection: "row", alignItems: "center", gap: space.sm },
	grow: { flex: 1 },
	actions: {
		flexDirection: "row",
		justifyContent: "flex-end",
		gap: space.sm,
	},
	chips: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
	skip: { alignSelf: "flex-start", paddingVertical: space.xs },
	pill: {
		flexDirection: "row",
		alignItems: "center",
		gap: space.xs,
		minHeight: 36,
		paddingHorizontal: space.lg,
		borderRadius: radius.pill,
	},
	pillStrong: { backgroundColor: colors.text },
	pillSoft: { backgroundColor: colors.onLightTrack },
	pillStrongText: { color: colors.onDark },
	pillText: { color: colors.text },
	pressed: { opacity: 0.7 },
	done: { flexDirection: "row", alignItems: "center", gap: space.md },
	check: {
		alignItems: "center",
		justifyContent: "center",
		backgroundColor: colors.violet,
	},
	line: { flexDirection: "row", alignItems: "center", gap: space.md },
	hint: {
		position: "absolute",
		top: 0,
		bottom: 0,
		flexDirection: "row",
		alignItems: "center",
		gap: space.xs,
	},
	hintRight: { left: space.md },
	hintLeft: { right: space.md },
	hintText: { color: colors.violet },
});
