import { WEEK_TREND_DAYS } from "@moosa/shared";
import { useFocusEffect, useRouter } from "expo-router";
import { type ComponentRef, useCallback, useRef, useState } from "react";
import { type ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { PausesLink } from "@/components/pauses/PausesLink";
import { AskMoosaLink } from "@/components/today/AskMoosaLink";
import { Contributors } from "@/components/today/Contributors";
import { DayCard } from "@/components/today/DayCard";
import { GoalCheckIns } from "@/components/today/GoalCheckIns";
import { MoosaCard } from "@/components/today/MoosaCard";
import { ScoreHero } from "@/components/today/ScoreHero";
import { Timeline } from "@/components/today/Timeline";
import { TrainedToday } from "@/components/today/TrainedToday";
import { WeekColumns } from "@/components/today/WeekColumns";
import { WeekReadyCard } from "@/components/today/WeekReadyCard";
import { Card, ErrorState, Screen, Section, Text } from "@/components/ui";
import { localDate, splitInsight } from "@/lib/display";
import { useGoals } from "@/lib/goals";
import { useReduceMotion } from "@/lib/motion";
import { useReview } from "@/lib/review";
import { space } from "@/lib/theme";
import {
	checkInWeekStart,
	type DaySelection,
	dateOf,
	dayLabel,
	isReviewDay,
	selectionFor,
	shiftDate,
	showWeekCard,
} from "@/lib/week";
import { useReviewRange, useWeekAnswers } from "@/lib/week-data";

export default function Today() {
	const [day, setDay] = useState<DaySelection>("Yesterday");
	const today = localDate(new Date());
	const query = useReview(day);
	useReview(day === "Today" ? "Yesterday" : "Today");
	// The week's seven days and the 21 before them, its usual.
	const range = useReviewRange(shiftDate(today, -(6 + WEEK_TREND_DAYS)), today);
	const review = query.data;
	const router = useRouter();
	const openWeek = () => router.push("/week");
	// Counted over the goals there are now, so a dropped goal never holds it up.
	const goalIds = (useGoals().data ?? []).map((g) => g.id);
	const week = useWeekAnswers(checkInWeekStart(today));
	const weekReady =
		week.ready && showWeekCard(new Date(), goalIds, week.answers);
	// The spinner belongs to the pull only; a background refetch stays quiet.
	const [pulled, setPulled] = useState(false);
	const refresh = {
		refreshing: pulled,
		onRefresh: () => {
			setPulled(true);
			// The spinner ends when both the day and the week are back.
			Promise.all([query.refetch(), range.refetch()]).finally(() =>
				setPulled(false),
			);
		},
	};
	// Coming back to the tab refetches, so a purchase that arrived meanwhile
	// shows up. The first focus is the mount, which already fetches.
	const { refetch } = query;
	const { refetch: refetchRange } = range;
	const mounted = useRef(false);
	useFocusEffect(
		useCallback(() => {
			if (mounted.current) {
				refetch({ cancelRefetch: false });
				refetchRange({ cancelRefetch: false });
			}
			mounted.current = true;
		}, [refetch, refetchRange]),
	);
	const insight = review ? splitInsight(review.insight) : null;
	// With nothing to ask, the day card is the way into the breakdown. Until
	// a contributor opens in its own panel (#106), the row scrolls there: the
	// hero's height plus the breakdown's place in the page under it.
	const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
	const heroHeight = useRef(0);
	const breakdownTop = useRef(0);
	const insets = useSafeAreaInsets();
	const reduced = useReduceMotion();
	const toBreakdown = () =>
		scrollRef.current?.scrollTo({
			y: Math.max(0, heroHeight.current + breakdownTop.current - insets.top),
			animated: !reduced,
		});

	return (
		<Screen
			keyboard
			refresh={refresh}
			scrollRef={scrollRef}
			hero={
				<View
					onLayout={(e) => {
						heroHeight.current = e.nativeEvent.layout.height;
					}}
				>
					<ScoreHero
						day={day}
						onDayChange={setDay}
						review={review}
						loading={query.isPending}
					/>
				</View>
			}
		>
			{/* The day card (#107) is the one thing to do, so it comes first.
			    Keyed on the reviewed date: another day starts its own run. */}
			{review && isReviewDay(day) ? (
				<DayCard
					key={review.date}
					review={review}
					day={day}
					onOpenPull={toBreakdown}
				/>
			) : query.isPending && isReviewDay(day) ? (
				<Card variant="alt" style={styles.placeholderTall} />
			) : null}
			{weekReady ? <WeekReadyCard onPress={openWeek} /> : null}
			{/* A failed background refetch keeps the last good week on screen. */}
			{range.isError && !range.data ? null : (
				<WeekColumns
					days={range.data?.days}
					selected={dateOf(day, today)}
					onSelect={(d) => setDay(selectionFor(d, today))}
					onOpenWeek={openWeek}
				/>
			)}
			{day === "Today" ? <TrainedToday /> : null}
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
			<MoosaCard />
			{review ? (
				<>
					{/* The insight sits under the hero, not in it: the number stays
					    the hero moment however long the sentence is. */}
					{insight ? (
						<Card variant="highlight" style={styles.insight}>
							{insight.summary ? (
								<Text variant="body">{insight.summary}</Text>
							) : null}
							{insight.tip ? (
								<View style={styles.tip}>
									<Text variant="label" tone="default">
										Try tomorrow
									</Text>
									<Text variant="body">{insight.tip}</Text>
								</View>
							) : null}
						</Card>
					) : null}
					{review.contributors.length > 0 ? (
						<View
							onLayout={(e) => {
								breakdownTop.current = e.nativeEvent.layout.y;
							}}
						>
							<Section title="What shaped the score">
								<Contributors
									contributors={review.contributors}
									tier={review.tier}
									day={day}
								/>
							</Section>
						</View>
					) : null}
					{review.goalCheckIns.length > 0 ? (
						<Section title="Your goals">
							<GoalCheckIns
								checkIns={review.goalCheckIns}
								day={dayLabel(day)}
							/>
						</Section>
					) : null}
					<PausesLink />
					<Section title="Purchases">
						<Timeline
							timeline={review.timeline}
							checkIns={review.goalCheckIns}
						/>
					</Section>
				</>
			) : (
				<>
					{query.isPending ? (
						<>
							<Card variant="alt" style={styles.placeholderShort} />
							<Card variant="alt" style={styles.placeholderShort} />
						</>
					) : null}
					<PausesLink />
				</>
			)}
			<AskMoosaLink />
		</Screen>
	);
}

const styles = StyleSheet.create({
	insight: { gap: space.md },
	tip: { gap: space.xs },
	placeholderShort: { height: 72 },
	placeholderTall: { height: 220 },
});
