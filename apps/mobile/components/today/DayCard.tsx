import type {
	AskAbout,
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
	View,
} from "react-native";
import Animated, {
	Keyframe,
	ReduceMotion,
	useAnimatedStyle,
	useSharedValue,
	withTiming,
} from "react-native-reanimated";
import {
	Actions,
	Choices,
	Receipt,
	Words,
} from "@/components/money/TeachParts";
import { BigNumber, Card, ScoreBar, Text } from "@/components/ui";
import {
	ANSWER_HOLD_MS,
	answeredLine,
	askGoalSubject,
	daySide,
	END_HOLD_MS,
	isLastAsk,
	NEW_RUN,
	runProgress,
	runStep,
	type Turn,
} from "@/lib/day-card";
import { splitMoney } from "@/lib/display";
import { tap } from "@/lib/haptics";
import { teachCopy } from "@/lib/money";
import { SWAP_DISTANCE, timing, useReduceMotion } from "@/lib/motion";
import { useRemoveContext, useSaveContext } from "@/lib/purchase-context";
import {
	CONTEXT_CHOICES,
	contextBody,
	contextCopy,
	kindLabel,
	NOTE_MAX,
} from "@/lib/purchase-context-copy";
import type { ReviewDay } from "@/lib/review";
import { colors, radius, space, type } from "@/lib/theme";
import {
	askReasonLine,
	askReasonsOf,
	type DayWord,
	dayCardCopy,
	fromWordsLine,
	guessLine,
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

// The gap under the card in the page, which closes with the card.
const ROW_GAP = space.rowGap;

export type DayCardProps = {
	review: TodayResponse;
	day: ReviewDay;
	/** #237: the run has ended and closed, so Today can show the next task. */
	onIdle?: () => void;
};

/**
 * The day card (#107), the one thing to do under the hero. While the day is
 * "for now" it asks about one purchase at a time, one tap each: the tap
 * shows what it counted as and the day's new score, then the next purchase
 * comes in, and the last one ends on today's room. The end does not stay:
 * after a few seconds, or a tap, the card fades and its place closes, so
 * what shaped the score moves up under the hero. With nothing to ask there
 * is no card.
 *
 * The card owns the save and keeps the purchase it is showing, so the
 * refetch that removes that purchase from the review changes nothing here.
 * "Settled" is only what this card saw happen in this visit.
 */
export function DayCard({ review, day, onIdle }: DayCardProps) {
	const reduced = useReduceMotion();
	const save = useSaveContext();
	const [run, dispatch] = useReducer(runStep, NEW_RUN);
	// The few words typed for the purchase being asked about.
	const [note, setNote] = useState<{ id: string; text: string } | null>(null);
	// #235: the answer chosen before Done; Moosa's guess until the user picks.
	const [chosen, setChosen] = useState<{
		id: string;
		kind: PurchaseContextKind | null;
	} | null>(null);
	const remove = useRemoveContext();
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

	// The card leaving: it fades as its height and the gap under it close,
	// so the page below moves up with it and does not jump afterwards. With
	// Reduce Motion on it fades where it stands. `closes` gives the next card
	// (a purchase that arrives later) a view of its own, at full height.
	const [leaving, setLeaving] = useState(false);
	const [closes, setCloses] = useState(0);
	const open = useSharedValue(1);
	const full = useSharedValue(0);
	const closing = useAnimatedStyle(() => {
		const at = open.get();
		return {
			opacity: at,
			height: reduced ? full.get() : full.get() * at,
			marginBottom: reduced ? 0 : -ROW_GAP * (1 - at),
		};
	});
	useEffect(() => {
		if (!ended || leaving) return;
		const hold = setTimeout(() => setLeaving(true), END_HOLD_MS);
		return () => clearTimeout(hold);
	}, [ended, leaving]);
	useEffect(() => {
		if (!leaving) return;
		const config = reduced ? timing.fade : timing.easeOut;
		open.set(withTiming(0, config));
		const done = setTimeout(() => {
			dispatch({ type: "close" });
			setLeaving(false);
			setCloses((n) => n + 1);
			open.set(1);
		}, config.duration + 50);
		return () => clearTimeout(done);
	}, [leaving, reduced, open]);

	// Done (#235): the chosen answer, the user's words, or both. Words alone
	// are filed by Moosa and the answer side says what it filed them as.
	const pick = (ask: AskAbout, kind: PurchaseContextKind | null) => {
		if (busy.current) return;
		const id = ask.transactionId;
		const words = note?.id === id ? note.text : "";
		if (kind === null && !words.trim()) return;
		busy.current = true;
		const last = isLastAsk(review.askAbout, run.answered);
		// The last answer's haptic is the hero's: the day settling.
		if (!last) tap();
		dispatch({ type: "pick", ask, kind, last });
		save.mutate(
			{
				id,
				source: "card",
				...contextBody(words, kind ?? undefined),
			},
			{
				onSuccess: (saved) =>
					dispatch({
						type: "saved",
						id,
						score: saved.score,
						kind: saved.context?.kind ?? null,
					}),
				onError: () => dispatch({ type: "failed", id }),
			},
		);
	};
	const undo = (id: string) =>
		remove.mutate(id, {
			onSuccess: () => {
				busy.current = false;
				dispatch({ type: "undo", id });
			},
		});

	if (now.side === "none") return <Idle onIdle={onIdle} />;

	const swapIn = reduced ? FADE_IN : TRAVEL_IN;
	const swapOut = reduced ? FADE_OUT : TRAVEL_OUT;
	// The first question is simply there; only what follows a tap arrives.
	const arrived = run.answered.length > 0 || run.failed;
	return (
		<Animated.View
			key={closes}
			onLayout={
				leaving ? undefined : (e) => full.set(e.nativeEvent.layout.height)
			}
			style={leaving ? [styles.leaving, closing] : undefined}
		>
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
								picked={
									now.picked ??
									(chosen?.id === now.ask.transactionId
										? chosen.kind
										: (now.ask.suggest ?? null))
								}
								onChoose={(kind) =>
									setChosen({ id: now.ask.transactionId, kind })
								}
								saving={now.picked !== null || save.isPending}
								reason={askReasonLine(
									askReasonsOf(now.ask),
									askGoalSubject(now.ask.transactionId, review.goalCheckIns),
								)}
								progress={runProgress(review.askTotal, review.askLeft)}
								failed={run.failed}
								note={
									note?.id === now.ask.transactionId ? note.text : undefined
								}
								onNote={(text) => setNote({ id: now.ask.transactionId, text })}
								onDone={(kind) => pick(now.ask, kind)}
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
								onUndo={() => undo(now.turn.ask.transactionId)}
								undoing={remove.isPending}
								undoFailed={remove.isError}
							/>
						</Animated.View>
					) : (
						<Animated.View key="end" entering={FADE_IN}>
							<Settled
								day={dayWord}
								room={review.todaysRoom?.amount ?? null}
								minHeight={height}
								onLeave={() => setLeaving(true)}
							/>
						</Animated.View>
					)}
				</View>
			</Card>
		</Animated.View>
	);
}

// One purchase and the five answers (#235): Moosa's guess is chosen
// already, a tap chooses another, and Done saves. The user's own words are
// enough without a chip.
function Question({
	ask,
	picked,
	onChoose,
	saving,
	reason,
	progress,
	failed,
	note,
	onNote,
	onDone,
}: {
	ask: AskAbout;
	/** The chosen answer: Moosa's guess until the user picks. */
	picked: PurchaseContextKind | null;
	onChoose: (kind: PurchaseContextKind | null) => void;
	saving: boolean;
	reason: string;
	/** Answered of all, 0..1; null when the bar is left out. */
	progress: number | null;
	failed: boolean;
	note: string | undefined;
	onNote: (text: string) => void;
	onDone: (kind: PurchaseContextKind | null) => void;
}) {
	const { value, unit } = splitMoney(ask.amount);
	const words = note ?? "";
	const guessed = ask.suggest !== undefined && picked === ask.suggest;
	return (
		<View style={styles.question}>
			<Text variant="caption" tone="muted" accessibilityRole="header">
				{dayCardCopy.caption}
			</Text>
			<View style={styles.what}>
				<View style={styles.head}>
					<Text variant="title" numberOfLines={2} style={styles.shrink}>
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
			<View style={styles.answers}>
				{guessed ? (
					<Text variant="label" tone="muted">
						{guessLine(ask.suggestWhy)}
					</Text>
				) : null}
				<Choices
					label={contextCopy.section}
					shown={CONTEXT_CHOICES.map((c) => ({ id: c.kind, label: c.label }))}
					picked={picked}
					onPick={(id) => onChoose(id as PurchaseContextKind | null)}
					moreLabel=""
				/>
			</View>
			<Words
				label={contextCopy.noteLabel}
				placeholder={dayCardCopy.wordsPlaceholder}
				value={words}
				onChange={onNote}
				max={NOTE_MAX}
				countLine={teachCopy.charsLeft}
				done={{
					label: teachCopy.done,
					onPress: () => onDone(picked),
					enabled: picked !== null || words.trim().length > 0,
					saving,
				}}
			/>
			{failed ? (
				<Text variant="label" tone="danger">
					{contextCopy.saveFailed}
				</Text>
			) : null}
			<Actions
				done={teachCopy.done}
				onDone={() => onDone(picked)}
				canDone={picked !== null || words.trim().length > 0}
				saving={saving}
			/>
		</View>
	);
}

// After Done: the answer given and what it counted as, with Undo. Words
// alone show Moosa's reading of them once it is back. A tap anywhere else
// moves on without waiting out the hold.
function Answered({
	turn,
	day,
	minHeight,
	onSkip,
	onUndo,
	undoing,
	undoFailed,
}: {
	turn: Turn;
	day: DayWord;
	/** The card's kept height, so the whole of it takes the tap. */
	minHeight: number;
	onSkip: () => void;
	onUndo: () => void;
	undoing: boolean;
	undoFailed: boolean;
}) {
	const reading = turn.kind === null && !turn.saved;
	const label = reading
		? dayCardCopy.reading
		: turn.kind
			? turn.fromWords
				? fromWordsLine(kindLabel(turn.kind))
				: kindLabel(turn.kind)
			: dayCardCopy.wordsKept;
	const line = reading
		? null
		: answeredLine(turn.kind, day, turn.saved ? turn.score : null);
	return (
		<Pressable
			accessibilityLabel={[label, line].filter(Boolean).join(". ")}
			onPress={onSkip}
			style={[styles.answered, { minHeight }]}
		>
			<Receipt
				line={label}
				detail={line}
				undo={teachCopy.undo}
				onUndo={onUndo}
				undoing={undoing || !turn.saved}
				onPress={onSkip}
			/>
			{undoFailed ? (
				<Text variant="label" tone="danger">
					{teachCopy.undoFailed}
				</Text>
			) : null}
		</Pressable>
	);
}

// The end of the run: the day is settled, and the next number to act on.
// It stays a few seconds; a tap lets the card go at once.
function Settled({
	day,
	room,
	minHeight,
	onLeave,
}: {
	day: DayWord;
	room: Money | null;
	/** The card's kept height: the end sits in the middle of it. */
	minHeight: number;
	onLeave: () => void;
}) {
	const money = room ? splitMoney(room) : null;
	return (
		<Pressable onPress={onLeave} style={[styles.settled, { minHeight }]}>
			<Text variant="title">{runEndLine(day)}</Text>
			{money ? (
				<View style={styles.head}>
					<Text variant="amount" tone="muted" style={styles.shrink}>
						{dayCardCopy.roomToday}
					</Text>
					<BigNumber value={money.value} unit={money.unit} size="figure" />
				</View>
			) : null}
		</Pressable>
	);
}

const styles = StyleSheet.create({
	// Clipped while its height closes.
	leaving: { overflow: "hidden" },
	shrink: { flexShrink: 1 },
	question: { gap: space.lg },
	answers: { gap: space.sm },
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
	// The receipt sits where the question's head was, not lost mid-card.
	answered: {
		gap: space.md,
		justifyContent: "flex-start",
		paddingTop: space.xs,
	},
	given: { flexDirection: "row", alignItems: "center", gap: space.sm },
	settled: { gap: space.md, justifyContent: "center" },
});

/** Nothing to ask: tells Today once, so the next task can take the place. */
function Idle({ onIdle }: { onIdle?: () => void }) {
	useEffect(() => {
		onIdle?.();
	}, [onIdle]);
	return null;
}
