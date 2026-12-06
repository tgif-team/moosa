import { useQueryClient } from "@tanstack/react-query";
import { useFocusEffect, useRouter } from "expo-router";
import type { ReactNode } from "react";
import { useCallback, useRef, useState } from "react";
import { StyleSheet } from "react-native";
import Animated from "react-native-reanimated";
import { SavingFor } from "@/components/money/SavingFor";
import { SplitOffer } from "@/components/money/SplitOffer";
import { ChoiceEcho } from "@/components/nudges/ChoiceEcho";
import { FinishRow } from "@/components/start/FinishRow";
import { DayCard, useDayQuestions } from "@/components/today/DayCard";
import { MoosaCard } from "@/components/today/MoosaCard";
import { ScoreHero } from "@/components/today/ScoreHero";
import { TodayRows } from "@/components/today/TodayRows";
import { TrainedToday } from "@/components/today/TrainedToday";
import { WeekReadyCard } from "@/components/today/WeekReadyCard";
import { TodayTrip } from "@/components/trips/TripsSection";
import { Card, ErrorState, Screen } from "@/components/ui";
import { useCheckin } from "@/lib/checkin";
import { commitmentsKey } from "@/lib/commitments";
import { startDue } from "@/lib/daily-start";
import { useDailyStart } from "@/lib/daily-start-store";
import { localDate, splitInsight } from "@/lib/display";
import { useGoals } from "@/lib/goals";
import { useWorkoutToday } from "@/lib/gym";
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
 * Today (#237, calmer in #315): the first open of the day plays the
 * morning flow over it (app/(app)/start.tsx); after that, Today is calm. The score and one sentence on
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
	// The pull refetches the day and Moosa's step state; its spinner shows
	// until both settle (Screen, #266).
	const client = useQueryClient();
	const refresh = useCallback(
		() =>
			Promise.all([
				query.refetch(),
				client.refetchQueries({ queryKey: commitmentsKey, type: "active" }),
			]),
		[query.refetch, client],
	);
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

	const task = useTask(day, today);

	// #315: the first open of the day starts with the morning flow, once
	// yesterday's review is there. Finished or skipped, it waits for tomorrow.
	const router = useRouter();
	const { done } = useDailyStart();
	const yesterdayReady =
		dayFrom(query.data, dateOf("Yesterday", today)) !== undefined;
	const opened = useRef<string | null>(null);
	// A demo reset forgets the day: the flow may open again in this session.
	if (done === null && opened.current !== null) opened.current = null;
	useFocusEffect(
		useCallback(() => {
			if (opened.current === today) return;
			if (!startDue({ done, today, ready: yesterdayReady })) return;
			opened.current = today;
			router.push("/start");
		}, [done, today, yesterdayReady, router]),
	);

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
			<TodayTrip />
			<SavingFor />
			<SplitOffer />
			{review ? (
				<Animated.View
					entering={waited.current ? fadeIn : undefined}
					style={styles.rest}
				>
					{/* #272: the pick from a nudge, said once. */}
					<ChoiceEcho />
					<MoosaCard
						step={step}
						date={isReviewDay(day) ? shown : null}
						dayWord={isReviewDay(day) ? day : dayHeading(shown)}
					/>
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
function useTask(selection: DaySelection, todayDate: string) {
	const router = useRouter();
	const yesterday = dateOf("Yesterday", todayDate);
	// #265: only what still moves today's or yesterday's score, as one row.
	const questions = useDayQuestions();
	const checkin = useCheckin(yesterday);
	const workout = useWorkoutToday().data;
	const goalIds = (useGoals().data ?? []).map((g) => g.id);
	const week = useWeekAnswers(checkInWeekStart(todayDate));
	const [held, setHeld] = useState<TaskKey | null>(null);
	const unfelt = checkin.isSuccess && checkin.data.checkin === null;
	const pending = pendingTasks({
		// #315: on Yesterday, what the skipped morning flow left, as one row.
		finish: selection === "Yesterday" && (questions > 0 || unfelt),
		day: selection === "Today" && questions > 0,
		week: week.ready && showWeekCard(new Date(), goalIds, week.answers),
		trained:
			selection === "Today" &&
			!!workout?.potentiallyTrains &&
			workout.trained !== "recorded",
	});
	const now = currentTask(pending, held, () => false);
	if (now !== held) setHeld(now);
	let node: ReactNode = null;
	if (now === "finish")
		node = <FinishRow left={questions + (unfelt ? 1 : 0)} />;
	else if (now === "day") node = <DayCard />;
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
