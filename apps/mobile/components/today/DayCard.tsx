import type {
	AskAbout,
	ContributorKey,
	Money,
	PurchaseContextKind,
	TodayResponse,
} from "@moosa/shared";
import { useEffect, useReducer, useRef, useState } from "react";
import {
	AccessibilityInfo,
	type LayoutChangeEvent,
	Pressable,
	StyleSheet,
	TextInput,
	View,
} from "react-native";
import Animated, { Keyframe, ReduceMotion } from "react-native-reanimated";
import {
	BigNumber,
	Card,
	Icon,
	PressScale,
	ScoreBar,
	Text,
} from "@/components/ui";
import {
	ANSWER_HOLD_MS,
	answeredLine,
	askGoalSubject,
	daySide,
	isLastAsk,
	NEW_RUN,
	runProgress,
	runStep,
	type Turn,
} from "@/lib/day-card";
import { biggestPull, splitMoney } from "@/lib/display";
import { tap } from "@/lib/haptics";
import { SWAP_DISTANCE, timing, useReduceMotion } from "@/lib/motion";
import { useSaveContext } from "@/lib/purchase-context";
import {
	CONTEXT_CHOICES,
	contextBody,
	contextCopy,
	kindLabel,
	NOTE_MAX,
} from "@/lib/purchase-context-copy";
import type { ReviewDay } from "@/lib/review";
import { base, colors, radius, space, type } from "@/lib/theme";
import {
	askReasonLine,
	askReasonsOf,
	type DayWord,
	dayCardCopy,
	pullLine,
	runEndLine,
} from "@/lib/today-copy";

// The card's content swaps in place: the old leaves to the left, the new
// arrives from the right, started together. With Reduce Motion on, and for
// the end of the run, it crossfades where it stands. The kit decides what
// plays (lib/motion), so nothing here is left for Reanimated to skip.
const TRAVEL_IN = new Keyframe({
	0: { opacity: 0, transform: [{ translateX: SWAP_DISTANCE }] },
	100: {
		opacity: 1,
		transform: [{ translateX: 0 }],
		easing: timing.swapIn.easing,
	},
})
	.duration(timing.swapIn.duration)
	.reduceMotion(ReduceMotion.Never);
const TRAVEL_OUT = new Keyframe({
	0: { opacity: 1, transform: [{ translateX: 0 }] },
	100: {
		opacity: 0,
		transform: [{ translateX: -SWAP_DISTANCE }],
		easing: timing.swapOut.easing,
	},
})
	.duration(timing.swapOut.duration)
	.reduceMotion(ReduceMotion.Never);
const FADE_IN = new Keyframe({
	0: { opacity: 0 },
	100: { opacity: 1, easing: timing.fade.easing },
})
	.duration(timing.fade.duration)
	.reduceMotion(ReduceMotion.Never);
const FADE_OUT = new Keyframe({
	0: { opacity: 1 },
	100: { opacity: 0, easing: timing.fade.easing },
})
	.duration(timing.fade.duration)
	.reduceMotion(ReduceMotion.Never);

export type DayCardProps = {
	review: TodayResponse;
	day: ReviewDay;
	/** The row shown when there is nothing to ask: open that contributor. */
	onOpenPull: (key: ContributorKey) => void;
};

/**
 * The day card (#107), the one thing to do under the hero. While the day is
 * "for now" it asks about one purchase at a time, one tap each: the tap
 * shows what it counted as and the day's new score, then the next purchase
 * comes in, and the last one ends on today's room. With nothing to ask it is
 * one row: what moved the day most, and the way into the breakdown.
 *
 * The card owns the save and keeps the purchase it is showing, so the
 * refetch that removes that purchase from the review changes nothing here.
 * "Settled" is only what this card saw happen in this visit.
 */
export function DayCard({ review, day, onOpenPull }: DayCardProps) {
	const reduced = useReduceMotion();
	const save = useSaveContext();
	const [run, dispatch] = useReducer(runStep, NEW_RUN);
	// The few words typed for the purchase being asked about.
	const [note, setNote] = useState<{ id: string; text: string } | null>(null);
	// The tallest content so far: the card keeps that height for the run.
	const [height, setHeight] = useState(0);
	const grow = (e: LayoutChangeEvent) => {
		const measured = Math.ceil(e.nativeEvent.layout.height);
		setHeight((h) => Math.max(h, measured));
	};
	// Two fingers on two chips are still one answer.
	const busy = useRef(false);
	const dayWord: DayWord = day === "Today" ? "today" : "yesterday";
	const now = daySide(run, review.askAbout);
	const { turn } = run;
	const turnId = turn?.ask.transactionId;
	const shown = turn?.shown ?? false;

	// The chosen chip is drawn first; the answer side follows it.
	useEffect(() => {
		if (turnId !== undefined && !shown) dispatch({ type: "show" });
	}, [turnId, shown]);
	useEffect(() => {
		if (turnId === undefined) {
			busy.current = false;
			return;
		}
		if (!shown) return;
		const hold = setTimeout(
			() => dispatch({ type: "held", id: turnId }),
			ANSWER_HOLD_MS,
		);
		return () => clearTimeout(hold);
	}, [turnId, shown]);

	// A screen reader hears the answer line and the end, which arrive on
	// their own after the tap.
	const spoken = turn?.saved
		? answeredLine(turn.kind, dayWord, turn.score)
		: null;
	useEffect(() => {
		if (spoken) AccessibilityInfo.announceForAccessibility(spoken);
	}, [spoken]);
	const ended = now.side === "end";
	useEffect(() => {
		if (ended) AccessibilityInfo.announceForAccessibility(runEndLine(dayWord));
	}, [ended, dayWord]);

	const pick = (ask: AskAbout, kind: PurchaseContextKind) => {
		if (busy.current) return;
		busy.current = true;
		const id = ask.transactionId;
		const last = isLastAsk(review.askAbout, run.answered);
		// The last answer's haptic is the hero's: the day settling.
		if (!last) tap();
		dispatch({ type: "pick", ask, kind, last });
		save.mutate(
			{
				id,
				source: "card",
				...contextBody(note?.id === id ? note.text : "", kind),
			},
			{
				onSuccess: (saved) =>
					dispatch({ type: "saved", id, score: saved.score }),
				onError: () => dispatch({ type: "failed", id }),
			},
		);
	};

	if (now.side === "idle") {
		const pull = biggestPull(review.contributors);
		if (!pull) return null;
		const line = pullLine(pull.key, pull.direction);
		return (
			<PressScale
				accessibilityRole="button"
				accessibilityLabel={line}
				onPress={() => onOpenPull(pull.key)}
				style={[base.card, base.row, styles.pull]}
			>
				<Text variant="amount" numberOfLines={1} style={styles.shrink}>
					{line}
				</Text>
				<Icon
					name="chevron.right"
					size={13}
					weight="semibold"
					color={colors.textFaint}
				/>
			</PressScale>
		);
	}

	const swapIn = reduced ? FADE_IN : TRAVEL_IN;
	const swapOut = reduced ? FADE_OUT : TRAVEL_OUT;
	// The first question is simply there; only what follows a tap arrives.
	const arrived = run.answered.length > 0 || run.failed;
	// The shorter sides fill the kept height, centred, so nothing below moves.
	const filled = [styles.filled, { minHeight: height }];
	return (
		<Card>
			<View style={{ minHeight: height }}>
				{now.side === "ask" ? (
					<Animated.View
						key={`ask:${now.ask.transactionId}`}
						entering={arrived ? (run.failed ? FADE_IN : swapIn) : undefined}
						exiting={now.picked ? swapOut : undefined}
						onLayout={grow}
					>
						<Question
							ask={now.ask}
							picked={now.picked}
							reason={askReasonLine(
								askReasonsOf(now.ask),
								askGoalSubject(now.ask.transactionId, review.goalCheckIns),
							)}
							progress={runProgress(review.askTotal, review.askLeft)}
							failed={run.failed}
							note={note?.id === now.ask.transactionId ? note.text : undefined}
							onNote={(text) => setNote({ id: now.ask.transactionId, text })}
							onPick={(kind) => pick(now.ask, kind)}
						/>
					</Animated.View>
				) : now.side === "answer" ? (
					<Animated.View
						key={`answer:${now.turn.ask.transactionId}`}
						entering={swapIn}
						// The day's last answer hands over to the end where it stands.
						exiting={now.turn.last ? FADE_OUT : swapOut}
					>
						<Answered
							turn={now.turn}
							day={dayWord}
							minHeight={height}
							onSkip={() =>
								dispatch({ type: "held", id: now.turn.ask.transactionId })
							}
						/>
					</Animated.View>
				) : (
					<Animated.View key="end" entering={FADE_IN} style={filled}>
						<Settled day={dayWord} room={review.todaysRoom?.amount ?? null} />
					</Animated.View>
				)}
			</View>
		</Card>
	);
}

// One purchase and the five answers. The purchase is the headline; the note
// field waits behind "Add a few words" and takes that row's place, so
// opening it moves nothing. Words typed here go with the answer tapped next.
function Question({
	ask,
	picked,
	reason,
	progress,
	failed,
	note,
	onNote,
	onPick,
}: {
	ask: AskAbout;
	picked: PurchaseContextKind | null;
	reason: string;
	/** Answered of all, 0..1; null when the bar is left out. */
	progress: number | null;
	failed: boolean;
	/** Undefined until the note field is opened. */
	note: string | undefined;
	onNote: (text: string) => void;
	onPick: (kind: PurchaseContextKind) => void;
}) {
	const { value, unit } = splitMoney(ask.amount);
	return (
		<View style={styles.question}>
			<Text variant="caption" tone="muted" accessibilityRole="header">
				{dayCardCopy.caption}
			</Text>
			<View style={styles.what}>
				<View style={styles.head}>
					<Text variant="title" numberOfLines={1} style={styles.shrink}>
						{ask.merchant}
					</Text>
					<BigNumber value={value} unit={unit} size="figure" />
				</View>
				<Text variant="body" tone="muted">
					{reason}
				</Text>
			</View>
			{progress !== null ? (
				<ScoreBar value={progress} accessibilityLabel="Answered so far" />
			) : null}
			<View
				accessibilityRole="radiogroup"
				accessibilityLabel={contextCopy.section}
				style={styles.chips}
			>
				{CONTEXT_CHOICES.map((c) => (
					<PressScale
						key={c.kind}
						accessibilityRole="radio"
						accessibilityState={{ checked: picked === c.kind }}
						accessibilityLabel={c.label}
						hitSlop={4}
						onPress={() => onPick(c.kind)}
						style={[base.pill, styles.chip, picked === c.kind && styles.chipOn]}
					>
						<Text
							variant="amount"
							tone={picked === c.kind ? "onDark" : "default"}
						>
							{c.label}
						</Text>
					</PressScale>
				))}
			</View>
			{note === undefined ? (
				<PressScale
					accessibilityRole="button"
					accessibilityLabel={dayCardCopy.addWords}
					onPress={() => onNote("")}
					style={styles.words}
				>
					<Text variant="amount" tone="muted">
						{dayCardCopy.addWords}
					</Text>
				</PressScale>
			) : (
				<TextInput
					autoFocus
					accessibilityLabel={contextCopy.noteLabel}
					placeholder={dayCardCopy.addWords}
					placeholderTextColor={colors.textFaint}
					value={note}
					onChangeText={onNote}
					maxLength={NOTE_MAX}
					returnKeyType="done"
					style={styles.input}
				/>
			)}
			{failed ? (
				<Text variant="label" tone="danger">
					{contextCopy.saveFailed}
				</Text>
			) : null}
		</View>
	);
}

// After a tap: the answer given, and what it counted as. One form for all
// five answers. A tap anywhere moves on without waiting out the hold.
function Answered({
	turn,
	day,
	minHeight,
	onSkip,
}: {
	turn: Turn;
	day: DayWord;
	/** The card's kept height, so the whole of it takes the tap. */
	minHeight: number;
	onSkip: () => void;
}) {
	const label = kindLabel(turn.kind);
	const line = answeredLine(turn.kind, day, turn.saved ? turn.score : null);
	return (
		<Pressable
			accessibilityLabel={`${label}. ${line}`}
			onPress={onSkip}
			style={[styles.answered, { minHeight }]}
		>
			<View style={[base.pill, styles.chip, styles.chipOn, styles.given]}>
				<Text variant="amount" tone="onDark">
					{label}
				</Text>
				<Icon
					name="checkmark"
					size={13}
					weight="semibold"
					color={colors.onDark}
				/>
			</View>
			<Text variant="amount">{line}</Text>
		</Pressable>
	);
}

// The end of the run: the day is settled, and the next number to act on.
function Settled({ day, room }: { day: DayWord; room: Money | null }) {
	const money = room ? splitMoney(room) : null;
	return (
		<View style={styles.settled}>
			<Text variant="title">{runEndLine(day)}</Text>
			{money ? (
				<View style={styles.head}>
					<Text variant="amount" tone="muted" style={styles.shrink}>
						{dayCardCopy.roomToday}
					</Text>
					<BigNumber value={money.value} unit={money.unit} size="figure" />
				</View>
			) : null}
		</View>
	);
}

const styles = StyleSheet.create({
	pull: { gap: space.md, minHeight: 52 },
	shrink: { flexShrink: 1 },
	filled: { justifyContent: "center" },
	question: { gap: space.md },
	what: { gap: space.xs },
	// The name and the amount sit on one baseline.
	head: {
		flexDirection: "row",
		justifyContent: "space-between",
		alignItems: "baseline",
		gap: space.md,
	},
	chips: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
	// The look of onboarding's Chip; here it sinks under a finger (PressScale).
	chip: {
		minHeight: 44,
		paddingHorizontal: space.lg,
		justifyContent: "center",
		backgroundColor: colors.surface,
		borderWidth: 1,
		borderColor: colors.line,
	},
	chipOn: { backgroundColor: colors.text, borderColor: colors.text },
	// The row and the field that takes its place are one height.
	words: { minHeight: 44, justifyContent: "center" },
	// The card is white, so the field sits on the page colour to be seen.
	input: {
		minHeight: 44,
		paddingHorizontal: 14,
		paddingVertical: space.sm,
		borderRadius: radius.md,
		fontSize: type.body.fontSize,
		color: colors.text,
		backgroundColor: colors.bg,
	},
	answered: {
		gap: space.md,
		alignItems: "flex-start",
		justifyContent: "center",
	},
	given: { flexDirection: "row", alignItems: "center", gap: space.sm },
	settled: { gap: space.md },
});
