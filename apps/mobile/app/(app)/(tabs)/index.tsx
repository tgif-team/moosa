import type { TodayResponse } from "@moosa/shared";
import { useFocusEffect, useRouter } from "expo-router";
import type { ReactNode } from "react";
import { useCallback, useRef, useState } from "react";
import { StyleSheet } from "react-native";
import Animated from "react-native-reanimated";
import { SavingFor } from "@/components/money/SavingFor";
import { SplitOffer } from "@/components/money/SplitOffer";
import { WhoIsThis } from "@/components/money/WhoIsThis";
import { CheckIn } from "@/components/today/CheckIn";
import { DayCard } from "@/components/today/DayCard";
import { MoosaCard } from "@/components/today/MoosaCard";
import { ScoreHero } from "@/components/today/ScoreHero";
import { TodayRows } from "@/components/today/TodayRows";
import { TrainedToday } from "@/components/today/TrainedToday";
import { WeekReadyCard } from "@/components/today/WeekReadyCard";
import { Card, ErrorState, Screen } from "@/components/ui";
import { useCheckin } from "@/lib/checkin";
import { localDate, splitInsight } from "@/lib/display";
import { useGoals } from "@/lib/goals";
import { useWorkoutToday } from "@/lib/gym";
import { useAsks } from "@/lib/money";
import { useMoosaContext } from "@/lib/moosa-context";
import { fadeIn } from "@/lib/motion";
import { dayFrom, useReviewToday } from "@/lib/review";
import { space } from "@/lib/theme";
import {
	currentTask,
	moosaStep,
	pendingTasks,
	type TaskKey,
} from "@/lib/today-flow";
import {
	checkInWeekStart,
	type DaySelection,
	dateOf,
	dayHeading,
	isReviewDay,
	remapSelection,
	showWeekCard,
} from "@/lib/week";
import { useWeekAnswers } from "@/lib/week-data";

/**
 * Today (#237): a 20-second daily ritual. The score and one sentence on
 * why (the hero), the one thing to do (the task card), one line from
 * Moosa, then three quiet rows for whoever wants more. Every element has
 * its job written in lib/today-flow.ts; nothing else is on the screen.
 */
export default function Today() {
	const [picked, setDay] = useState<DaySelection>("Yesterday");
	const today = localDate(new Date());
	// The tab can stay open past midnight, so the picked day is read against
	// today on every render.
	const day = remapSelection(picked, today);
	const query = useReviewToday();
	const review = dayFrom(query.data, dateOf(day, today));
	const waited = useRef(false);
	if (query.isPending && !review) waited.current = true;
	// The spinner belongs to the pull only; a background refetch stays quiet.
	const [pulled, setPulled] = useState(false);
	const refresh = {
		refreshing: pulled,
		onRefresh: () => {
			setPulled(true);
			query.refetch().finally(() => setPulled(false));
		},
	};
	// Coming back to the tab refetches, so a purchase that arrived meanwhile
	// shows up. The first focus is the mount, which already fetches.
	const { refetch } = query;
	const mounted = useRef(false);
	useFocusEffect(
		useCallback(() => {
			if (mounted.current) refetch({ cancelRefetch: false });
			mounted.current = true;
		}, [refetch]),
	);

	const insight = review ? splitInsight(review.insight) : null;
	// Moosa, opened from here, is about the day on screen (#236).
	const shown = dateOf(day, today);
	useMoosaContext({
		screen: "day",
		label: isReviewDay(day) ? day : dayHeading(shown),
		date: shown,
	});
	// While learning, the hero already says "Learning you, day 2 of 7": the
	// sentence after it is the why.
	const why =
		review?.stage === "learning"
			? (insight?.summary
					.split(/(?<=\.)\s+/)
					.slice(1)
					.join(" ") ?? null)
			: (insight?.summary ?? null);
	const step = moosaStep(
		insight?.tip ?? null,
		isReviewDay(day) ? day : "older",
	);

	const task = useTask(day, today, review);

	return (
		<Screen
			keyboard
			refresh={refresh}
			hero={
				<ScoreHero
					day={day}
					onDayChange={setDay}
					review={review}
					loading={query.isPending}
					why={why}
				/>
			}
		>
			{query.isError ? (
				<ErrorState
					message={
						review
							? "This day couldn't refresh. You're looking at the last version Moosa has."
							: "Moosa couldn't load this day. Check your connection and try again."
					}
					onRetry={() => query.refetch()}
					retrying={query.isFetching}
				/>
			) : null}
			{task.node}
			<SavingFor />
			<SplitOffer />
			{review ? (
				<Animated.View
					entering={waited.current ? fadeIn : undefined}
					style={styles.rest}
				>
					<MoosaCard step={step} />
					<TodayRows review={review} day={day} />
				</Animated.View>
			) : query.isPending ? (
				<>
					<Card variant="alt" style={styles.placeholderTall} />
					<Card variant="alt" style={styles.placeholderShort} />
				</>
			) : null}
		</Screen>
	);
}

// The one task card (lib/today-flow.ts has the order). A card that is
// mid-answer keeps its place; answered, the next one takes it.
function useTask(
	selection: DaySelection,
	todayDate: string,
	shownReview: TodayResponse | undefined,
) {
	const router = useRouter();
	const yesterday = dateOf("Yesterday", todayDate);
	const asks = useAsks().data ?? [];
	const checkin = useCheckin(yesterday);
	const workout = useWorkoutToday().data;
	const goalIds = (useGoals().data ?? []).map((g) => g.id);
	const week = useWeekAnswers(checkInWeekStart(todayDate));
	const [held, setHeld] = useState<TaskKey | null>(null);
	const [dayRunning, setDayRunning] = useState(true);
	const [whoRunning, setWhoRunning] = useState(true);
	const [checkinOpen, setCheckinOpen] = useState(true);
	const reviewDay = isReviewDay(selection);
	const pending = pendingTasks({
		day:
			reviewDay && shownReview !== undefined && shownReview.askAbout.length > 0,
		who: asks.length > 0,
		checkin:
			selection === "Yesterday" &&
			checkin.isSuccess &&
			checkin.data.checkin === null,
		week: week.ready && showWeekCard(new Date(), goalIds, week.answers),
		trained:
			selection === "Today" &&
			!!workout?.potentiallyTrains &&
			workout.trained !== "recorded",
	});
	const now = currentTask(pending, held, (k) =>
		k === "day"
			? dayRunning && reviewDay && shownReview !== undefined
			: k === "who"
				? whoRunning
				: k === "checkin"
					? checkinOpen && selection === "Yesterday"
					: false,
	);
	if (now !== held) {
		setHeld(now);
		if (now === "day") setDayRunning(true);
		if (now === "who") setWhoRunning(true);
		if (now === "checkin") setCheckinOpen(true);
	}
	let node: ReactNode = null;
	if (now === "day" && shownReview && isReviewDay(selection))
		node = (
			<DayCard
				key={shownReview.date}
				review={shownReview}
				day={selection}
				onIdle={() => setDayRunning(false)}
			/>
		);
	else if (now === "who")
		node = <WhoIsThis onIdle={() => setWhoRunning(false)} />;
	else if (now === "checkin")
		node = (
			<CheckIn
				key={`checkin-${yesterday}`}
				date={yesterday}
				onDone={() => setCheckinOpen(false)}
			/>
		);
	else if (now === "week")
		node = <WeekReadyCard onPress={() => router.push("/week")} />;
	else if (now === "trained") node = <TrainedToday />;
	return { key: now, node };
}

const styles = StyleSheet.create({
	rest: { gap: space.rowGap },
	placeholderShort: { height: 72 },
	placeholderTall: { height: 160 },
});
