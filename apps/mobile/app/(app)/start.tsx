import type { TodayResponse } from "@moosa/shared";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import Animated, { FadeIn } from "react-native-reanimated";
import { QuestionCard } from "@/components/deck/QuestionCard";
import { StepScreen } from "@/components/onboarding/StepScreen";
import { FeelPicker } from "@/components/start/FeelPicker";
import { MovedList } from "@/components/start/MovedList";
import { MoosaCard } from "@/components/today/MoosaCard";
import {
	OnDark,
	RollingNumber,
	ScoreBar,
	Stat,
	Tag,
	Text,
} from "@/components/ui";
import { splitSigned, useSafeToSpend } from "@/lib/balance";
import { useCheckin } from "@/lib/checkin";
import {
	dayTitle,
	movedRows,
	START_STEPS,
	type StartStep,
	startCopy,
	startSteps,
} from "@/lib/daily-start";
import { useDailyStart } from "@/lib/daily-start-store";
import { choicesOf, type DeckItem, guessOf, guessWhy } from "@/lib/deck";
import { useAnswerItem } from "@/lib/deck-answer";
import { useDeckItems } from "@/lib/deck-data";
import {
	localDate,
	scoreFraction,
	splitInsight,
	splitMoney,
	tierTone,
} from "@/lib/display";
import { settled, tap } from "@/lib/haptics";
import { timing } from "@/lib/motion";
import { CONTEXT_CHOICES } from "@/lib/purchase-context-copy";
import { useRevealed } from "@/lib/reveal-store";
import { dayFrom, useReviewToday } from "@/lib/review";
import { colors, radius, space } from "@/lib/theme";
import { moosaStep } from "@/lib/today-flow";
import { dateOf } from "@/lib/week";

/** At most this many purchases are asked about in the morning. */
const ASK_MAX = 3;

/**
 * The daily start (#315): the first open of the day, one thing per screen.
 * Yesterday (the score counting up, one sentence, what moved it), then what
 * only you can fill in, then the one thing for today. "Skip" on every step;
 * once opened, it doesn't come back until tomorrow (Today marks the day). `step=fill`
 * opens it on the filling-in, from Today's "things left for yesterday" row.
 */
export default function Start() {
	const params = useLocalSearchParams<{ step?: string }>();
	const router = useRouter();
	const today = localDate(new Date());
	const yesterday = dateOf("Yesterday", today);
	const reviews = useReviewToday();
	const review = dayFrom(reviews.data, yesterday);
	const { markDone } = useDailyStart();
	const { markRevealed } = useRevealed();
	const deck = useDeckItems("today");
	const checkin = useCheckin(yesterday);

	// The questions are fixed when the flow opens, so answering one never
	// reshuffles what is left.
	const asked = useRef<DeckItem[] | null>(null);
	if (asked.current === null && !deck.pending)
		asked.current = deck.items.slice(0, ASK_MAX);
	const questions = asked.current ?? [];
	// The steps are decided once the questions and the check-in are in, so
	// answering never makes a step vanish under you.
	const frozen = useRef<StartStep[] | null>(null);
	if (frozen.current === null && asked.current !== null && !checkin.isPending)
		frozen.current = startSteps({
			questions: questions.length,
			checkedIn: checkin.data?.checkin != null,
		});
	const steps = frozen.current ?? [...START_STEPS];
	const [step, setStep] = useState<StartStep>(
		params.step === "fill" ? "fill" : "yesterday",
	);
	const at = Math.max(0, steps.indexOf(step));

	const finish = () => {
		markDone(today);
		if (review?.date) markRevealed(review.date);
		router.back();
	};
	const next = () => {
		tap();
		const after = steps[at + 1];
		if (after) setStep(after);
		else {
			settled();
			finish();
		}
	};
	const progress = { current: at + 1, total: steps.length };

	if (!review || asked.current === null) {
		return (
			<StepScreen title="" hideLogo onSkip={finish}>
				<View />
			</StepScreen>
		);
	}

	if (step === "yesterday")
		return (
			<StepScreen
				title={dayTitle(yesterday)}
				hideLogo
				progress={progress}
				onSkip={finish}
				primary={{ label: startCopy.next, onPress: next }}
			>
				<Yesterday review={review} onRevealed={markRevealed} />
			</StepScreen>
		);

	if (step === "fill")
		return (
			<StepScreen
				title={questions.length > 0 ? startCopy.fillTitle : startCopy.feelOnly}
				why={questions.length > 0 ? startCopy.fillWhy : startCopy.feelWhy}
				hideLogo
				progress={progress}
				onBack={at > 0 ? () => setStep(steps[at - 1]) : undefined}
				onSkip={finish}
				primary={{ label: startCopy.next, onPress: next }}
			>
				<Fill
					questions={questions}
					date={yesterday}
					score={review.score}
					showFeelTitle={questions.length > 0}
				/>
			</StepScreen>
		);

	return (
		<StepScreen
			title={dayTitle(today)}
			why={startCopy.todayWhy}
			hideLogo
			progress={progress}
			onBack={at > 0 ? () => setStep(steps[at - 1]) : undefined}
			primary={{ label: startCopy.start, onPress: next }}
		>
			<Today review={review} date={yesterday} />
		</StepScreen>
	);
}

/** Step 1: yesterday's score counts up, then the why and what moved it. */
function Yesterday({
	review,
	onRevealed,
}: {
	review: TodayResponse;
	onRevealed: (date: string) => void;
}) {
	// The flow is the reveal now: Today's hero won't count up again.
	useEffect(() => onRevealed(review.date), [onRevealed, review.date]);
	const why = splitInsight(review.insight).summary;
	const rows = movedRows(review).slice(0, 3);
	if (review.score === null || review.tier === null)
		return (
			<View style={styles.block}>
				<Text variant="title" tone="onDark">
					Learning you, day {review.learning.daysCounted} of{" "}
					{review.learning.daysNeeded}
				</Text>
				<ScoreBar
					value={Math.min(
						1,
						review.learning.daysCounted / review.learning.daysNeeded,
					)}
					onDark
					accessibilityLabel="Learning progress"
				/>
				<Text variant="body" tone="onDark" style={styles.why}>
					{why}
				</Text>
			</View>
		);
	const tone = tierTone(review.tier.key);
	return (
		<View style={styles.block}>
			<View style={styles.scoreRow}>
				<RollingNumber
					value={review.score}
					unit="/100"
					countFrom={0}
					unfinished={review.provisional}
					onDark
				/>
				<Tag label={review.tier.label} tone={tone} />
			</View>
			<ScoreBar
				value={scoreFraction(review.score)}
				tone={tone}
				animated
				countFrom={0}
				onDark
				accessibilityLabel={`Score ${review.score} of 100, ${review.tier.label}`}
			/>
			<Text variant="body" tone="onDark" style={styles.why}>
				{why}
			</Text>
			<Animated.View
				entering={FadeIn.delay(timing.enter.duration * 2).duration(
					timing.fade.duration,
				)}
				style={styles.moved}
			>
				{rows.length > 0 ? (
					<>
						<Text variant="label">{startCopy.moved}</Text>
						<MovedList rows={rows} />
					</>
				) : (
					<Text variant="body" tone="onDarkMuted">
						{startCopy.quiet}
					</Text>
				)}
			</Animated.View>
		</View>
	);
}

/** Step 2: the purchases still waiting, one at a time, then the feel. */
function Fill({
	questions,
	date,
	score,
	showFeelTitle,
}: {
	questions: DeckItem[];
	date: string;
	score: number | null;
	showFeelTitle: boolean;
}) {
	const answerItem = useAnswerItem();
	const [done, setDone] = useState<ReadonlySet<string>>(new Set());
	const [open, setOpen] = useState(true);
	const [failed, setFailed] = useState(false);
	const current = questions.find((q) => !done.has(q.id)) ?? null;
	// The score you came in with, so its change shows while you answer.
	const from = useRef(score);
	const now = dayFrom(useReviewToday().data, date)?.score ?? null;
	const moved = from.current !== null && now !== null && now !== from.current;

	const answer = (
		item: DeckItem,
		a: { choice: ReturnType<typeof guessOf>; words: string | null },
	) => {
		tap();
		setFailed(false);
		setDone((d) => new Set(d).add(item.id));
		answerItem.save(item, a, {
			onError: () => {
				setFailed(true);
				setDone((d) => {
					const back = new Set(d);
					back.delete(item.id);
					return back;
				});
			},
		});
	};

	return (
		<View style={styles.block}>
			{current ? (
				<Animated.View key={current.id} entering={FadeIn}>
					<QuestionCard
						item={current}
						top
						open={open}
						onOpen={() => setOpen(true)}
						choices={choicesOf(current, CONTEXT_CHOICES)}
						guess={guessOf(current, CONTEXT_CHOICES)}
						guessWhy={guessWhy(current)}
						onTyping={() => {}}
						onPick={(choice) => answer(current, { choice, words: null })}
						onWords={(words) => answer(current, { choice: null, words })}
					/>
				</Animated.View>
			) : null}
			{questions.length > 1 && current ? (
				<Text variant="label">
					{questions.indexOf(current) + 1} of {questions.length}
				</Text>
			) : null}
			{failed ? (
				<Text variant="label" tone="danger">
					Couldn't save that. Check your connection and tap again.
				</Text>
			) : null}
			{moved && from.current !== null && now !== null ? (
				<Animated.View entering={FadeIn} style={styles.change}>
					<Text variant="amount" tone="onDark">
						{startCopy.change(from.current, now)}
					</Text>
				</Animated.View>
			) : null}
			{showFeelTitle ? (
				<Text variant="title" tone="onDark" style={styles.feelTitle}>
					{startCopy.feelAfter}
				</Text>
			) : null}
			<FeelPicker date={date} />
		</View>
	);
}

/** Step 3: Moosa's one step for today, and the day's money in two figures. */
function Today({ review, date }: { review: TodayResponse; date: string }) {
	const tip = splitInsight(review.insight).tip;
	const step = moosaStep(tip, "Yesterday");
	const safe = useSafeToSpend().data;
	const room = review.todaysRoom;
	const perDay = safe?.perDay ? splitSigned(safe.perDay) : null;
	const roomMoney = room ? splitMoney(room.amount) : null;
	return (
		<View style={styles.block}>
			<OnDark.Provider value={false}>
				<MoosaCard step={step} date={date} dayWord="Yesterday" />
			</OnDark.Provider>
			{perDay || roomMoney ? (
				<View style={styles.stats}>
					{perDay ? (
						<Stat
							label={startCopy.safe}
							value={`${perDay.negative ? "\u2212" : ""}${perDay.value}`}
							unit={perDay.unit}
							onDark
						/>
					) : null}
					{room && roomMoney ? (
						<Stat
							label={`${room.label.charAt(0).toUpperCase()}${room.label.slice(1)} room today`}
							value={roomMoney.value}
							unit={roomMoney.unit}
							onDark
						/>
					) : null}
				</View>
			) : null}
		</View>
	);
}

const styles = StyleSheet.create({
	block: { gap: space.md },
	scoreRow: {
		flexDirection: "row",
		alignItems: "flex-end",
		justifyContent: "space-between",
		gap: space.md,
	},
	why: { fontSize: 17, lineHeight: 24 },
	moved: { gap: space.sm, marginTop: space.lg },
	change: {
		alignSelf: "flex-start",
		paddingHorizontal: space.lg,
		paddingVertical: space.sm,
		borderRadius: radius.pill,
		backgroundColor: colors.onDarkTrack,
	},
	feelTitle: { marginTop: space.lg },
	stats: { flexDirection: "row", gap: space.lg, marginTop: space.md },
});
