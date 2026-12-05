import { WEEK_TREND_DAYS } from "@moosa/shared";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { BudgetCard } from "@/components/money/BudgetCard";
import { MoneyIn } from "@/components/money/MoneyIn";
import { WhoIsThis } from "@/components/money/WhoIsThis";
import { PausesLink } from "@/components/pauses/PausesLink";
import { AskMoosaLink } from "@/components/today/AskMoosaLink";
import { CheckIn } from "@/components/today/CheckIn";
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
import { tipLabel } from "@/lib/checkin-copy";
import { localDate, splitInsight } from "@/lib/display";
import { useGoals } from "@/lib/goals";
import { useReview } from "@/lib/review";
import { space } from "@/lib/theme";
import {
	checkInWeekStart,
	type DaySelection,
	dateOf,
	dayLabel,
	isReviewDay,
	remapSelection,
	selectionFor,
	shiftDate,
	showWeekCard,
} from "@/lib/week";
import { useReviewRange, useWeekAnswers } from "@/lib/week-data";

export default function Today() {
	const [picked, setDay] = useState<DaySelection>("Yesterday");
	const today = localDate(new Date());
	// The tab can stay open past midnight, so the picked day is read against
	// today on every render.
	const day = remapSelection(picked, today);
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
				/>
			}
		>
			{/* The day card (#107) is the one thing to do, so it comes first.
			    Keyed on the reviewed date: another day starts its own run. */}
			{review && isReviewDay(day) ? (
				<DayCard key={review.date} review={review} day={day} />
			) : query.isPending && isReviewDay(day) ? (
				<Card variant="alt" style={styles.placeholderTall} />
			) : null}
			{/* The morning check-in (#66) comes right after: it never moves the
			    score, so it sits after the one card that does. Keyed on the
			    date, so a new day brings a fresh card. */}
			{day === "Yesterday" ? (
				<CheckIn
					key={`checkin-${dateOf("Yesterday", today)}`}
					date={dateOf("Yesterday", today)}
				/>
			) : null}
			{/* What shaped the score is next, above the fold: with nothing to
			    ask, and once the day card has left, it is the first thing under
			    the hero. */}
			{review && review.contributors.length > 0 ? (
				<Section title="What shaped the score">
					<Contributors
						contributors={review.contributors}
						tier={review.tier}
						day={day}
					/>
				</Section>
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
			<BudgetCard />
			<WhoIsThis />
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
										{tipLabel(day === "Yesterday")}
									</Text>
									<Text variant="body">{insight.tip}</Text>
								</View>
							) : null}
						</Card>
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
					<MoneyIn date={review.date} />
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
