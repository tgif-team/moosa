import type { Goal, WeekSummary } from "@moosa/shared";
import { useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Alert, StyleSheet, View } from "react-native";
import { ErrorState, GlassSheet, Loading, Stat, Text } from "@/components/ui";
import { WeekGoalCard } from "@/components/week/WeekGoalCard";
import { errorText, LATER } from "@/lib/connections-data";
import { keepAmountsTogether, localDate } from "@/lib/display";
import { useGoals } from "@/lib/goals";
import { useDeleteGoal } from "@/lib/settings-data";
import { canDeleteGoal } from "@/lib/settings-hub";
import { space } from "@/lib/theme";
import {
	checkInWeekStart,
	goalChanged,
	trendLine,
	WEEK_CHANGE_LINE,
	WEEK_LEARNING_CHECKIN_LINE,
	weekdayName,
	weekRangeLabel,
} from "@/lib/week";
import { useReviewWeek, useWeekAnswers } from "@/lib/week-data";

// The weekly check-in, a full glass layer over Today: how the week went, then
// Keep, Adjust or Drop for each goal. It draws the first summary it loaded for
// the whole visit, because changing a goal refreshes every review query.

type Snapshot = { summary: WeekSummary; goals: Goal[] };

export default function Week() {
	const router = useRouter();
	const start = checkInWeekStart(localDate(new Date()));
	const week = useReviewWeek(start);
	const { answers, ready, setAnswer } = useWeekAnswers(start);
	const goals = useGoals();
	const remove = useDeleteGoal();

	// Taken once both are fresh, so the figures match Today for the same dates.
	const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
	if (
		snapshot === null &&
		week.data &&
		goals.data &&
		!week.isFetching &&
		!goals.isFetching
	) {
		setSnapshot({ summary: week.data, goals: goals.data });
	}

	// What each goal is compared with to tell it was adjusted: the goal as the
	// check-in opened, or as it stood when its answer was last taken back.
	const baseline = useRef(new Map<string, Goal>());

	// A goal changed in the editor counts as adjusted, and one removed in
	// Settings as dropped. Only unanswered goals, and only once everything has
	// loaded; each answer it sets makes that goal answered, so it settles.
	const current = goals.data;
	useEffect(() => {
		if (snapshot === null || current === undefined || !ready) return;
		for (const { goalId } of snapshot.summary.goals) {
			if (answers[goalId] !== undefined) continue;
			const now = current.find((g) => g.id === goalId);
			const before =
				baseline.current.get(goalId) ??
				snapshot.goals.find((g) => g.id === goalId);
			if (now === undefined) setAnswer(goalId, "drop");
			else if (before && goalChanged(before, now)) setAnswer(goalId, "adjust");
		}
	}, [snapshot, current, ready, answers, setAnswer]);

	// Goals dropped in this visit whose refetch may not have landed: they count
	// as gone, so a second drop can't remove the last goal.
	const gone = useRef(new Set<string>());
	const goalCount = (current ?? []).filter(
		(g) => !gone.current.has(g.id),
	).length;

	function askDrop(goalId: string) {
		if (remove.isPending || !canDeleteGoal(goalCount)) return;
		Alert.alert(
			"Drop this goal?",
			"Moosa stops checking in on it. This can't be undone.",
			[
				{ text: "Keep it", style: "cancel" },
				{
					text: "Drop",
					style: "destructive",
					onPress: () => {
						gone.current.add(goalId);
						remove.mutate(goalId, {
							onSuccess: () => setAnswer(goalId, "drop"),
							onError: (e) => {
								gone.current.delete(goalId);
								Alert.alert("Couldn't drop this goal", errorText(e, LATER));
							},
						});
					},
				},
			],
		);
	}

	function change(goalId: string) {
		// From here on, only a new change to the goal counts as adjusting it.
		const now = current?.find((g) => g.id === goalId);
		if (now) baseline.current.set(goalId, now);
		setAnswer(goalId, null);
	}

	// The cards wait for the stored answers, so an answer given first can't
	// overwrite them.
	if (snapshot === null || !ready) {
		return (
			<GlassSheet variant="full" title="Your week">
				{week.isError || goals.isError ? (
					<ErrorState
						message="Your week didn't load. Try again?"
						onRetry={() => {
							if (week.isError) week.refetch();
							if (goals.isError) goals.refetch();
						}}
						retrying={week.isFetching || goals.isFetching}
					/>
				) : (
					<Loading />
				)}
			</GlassSheet>
		);
	}

	const { summary } = snapshot;
	const trend = trendLine(summary.trend);
	return (
		<GlassSheet variant="full" title="Your week">
			<Text variant="body" tone="onDarkMuted">
				{weekRangeLabel(summary.start, summary.end, summary.complete)}
			</Text>
			{summary.average !== null ? (
				<View style={styles.summary}>
					<View style={styles.stats}>
						<Stat onDark label="Average" value={String(summary.average)} />
						{summary.bestDay ? (
							<Stat
								onDark
								label="Best day"
								value={`${weekdayName(summary.bestDay.date).slice(0, 3)} ${summary.bestDay.score}`}
							/>
						) : null}
					</View>
					{trend ? (
						<Text variant="body" tone="onDarkMuted">
							{trend}
						</Text>
					) : null}
					<Text variant="body">
						{keepAmountsTogether(summary.sentences.text)}
					</Text>
				</View>
			) : (
				<Text variant="body">{WEEK_LEARNING_CHECKIN_LINE}</Text>
			)}
			{summary.goals.map((goal) => (
				<WeekGoalCard
					key={goal.goalId}
					goal={goal}
					complete={summary.complete}
					answer={answers[goal.goalId]}
					canDrop={canDeleteGoal(goalCount)}
					dropping={remove.isPending && remove.variables === goal.goalId}
					onKeep={() => setAnswer(goal.goalId, "keep")}
					onAdjust={() =>
						router.push({
							pathname: "/goals-settings",
							params: { goal: goal.goalId },
						})
					}
					onDrop={() => askDrop(goal.goalId)}
					onChange={() => change(goal.goalId)}
				/>
			))}
			<Text variant="body" tone="onDarkMuted">
				{WEEK_CHANGE_LINE}
			</Text>
		</GlassSheet>
	);
}

const styles = StyleSheet.create({
	summary: { gap: space.md },
	stats: { flexDirection: "row", gap: space.md },
});
