import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { DayPlanCard } from "@/components/days/DayPlanCard";
import { DayStory } from "@/components/days/DayStory";
import { DaysHero } from "@/components/days/DaysHero";
import { DayTimeline } from "@/components/days/DayTimeline";
import { InsightCard } from "@/components/days/InsightCard";
import { PatternNudgeCard } from "@/components/nudges/PatternNudgeCard";
import { DaysTrips } from "@/components/trips/TripsSection";
import {
	Button,
	Card,
	ErrorState,
	Group,
	GroupRow,
	Screen,
	Section,
	Text,
} from "@/components/ui";
import { useDayInsights, useDayPlan, useDays } from "@/lib/days-data";
import { dayInSentence, dayName, whenOf } from "@/lib/days-plan";
import { localDate } from "@/lib/display";
import { useGoals } from "@/lib/goals";
import { useMoosaContext } from "@/lib/moosa-context";
import { usePatterns } from "@/lib/patterns-data";
import { space } from "@/lib/theme";

// Your days (#239, #268): plan a day, live it, see what it did. The hero
// runs from the first day Moosa has to a week ahead. Under it, the chosen
// day: ahead, its plan and what it could cost; today, the plan, the
// timeline so far and a line to tell Moosa what it missed; a past day, what
// happened, against its plan when there was one, and Moosa's one
// conclusion. Then what your days do to your money, as a few cards that
// each lead somewhere.
export default function YourDays() {
	const router = useRouter();
	const params = useLocalSearchParams<{ date?: string }>();
	const days = useDays();
	const patterns = usePatterns();
	const insights = useDayInsights();
	const goals = useGoals().data ?? [];
	const today = localDate(new Date());
	const [picked, setPicked] = useState<string | null>(null);

	// "Plan tomorrow" on Today opens this tab on that day.
	useEffect(() => {
		if (params.date && /^\d{4}-\d{2}-\d{2}$/.test(params.date))
			setPicked(params.date);
	}, [params.date]);

	const list = days.days;
	const selected = picked ?? today;
	const day = list.find((d) => d.date === selected) ?? null;
	const when = whenOf(selected, today);
	const plan = useDayPlan(selected);
	const goalWords = new Map(goals.map((g) => [g.id, g.originalWords]));
	const found = patterns.data?.patterns ?? [];
	const answers = found.length + days.comparisons.length;

	useMoosaContext({
		screen: "day",
		label: dayName(selected, today),
		date: selected,
	});

	const [pulled, setPulled] = useState(false);
	const refresh = {
		refreshing: pulled,
		onRefresh: () => {
			setPulled(true);
			Promise.all([
				days.refetch(),
				plan.refetch(),
				insights.refetch(),
				patterns.refetch(),
			]).finally(() => setPulled(false));
		},
	};
	// Coming back refetches; the first focus is the mount, which fetches.
	const mounted = useRef(false);
	const { refetch: refetchDays } = days;
	const { refetch: refetchPlan } = plan;
	useFocusEffect(
		useCallback(() => {
			if (mounted.current) {
				refetchDays({ cancelRefetch: false });
				refetchPlan({ cancelRefetch: false });
			}
			mounted.current = true;
		}, [refetchDays, refetchPlan]),
	);

	const older = () => {
		if (days.hasNextPage && !days.isFetchingNextPage) days.fetchNextPage();
	};

	const addTo = () =>
		router.push({
			pathname: "/add",
			params: { date: selected, step: "event" },
		});

	const p = plan.data;
	const showPlan = p && (when !== "past" ? true : p.set && p.items.length > 0);

	return (
		<Screen
			refresh={refresh}
			hero={
				<DaysHero
					days={list}
					selected={selected}
					onSelect={setPicked}
					today={today}
					calendar={days.calendar}
					loading={!days.loaded}
					onOlder={older}
					loadingOlder={days.isFetchingNextPage}
				/>
			}
		>
			{days.isError ? (
				<ErrorState
					message={
						days.loaded
							? "Your days couldn't refresh. This is the last view Moosa has."
							: "Moosa couldn't load your days. Check your connection and try again."
					}
					onRetry={() => days.refetch()}
					retrying={days.isFetching}
				/>
			) : null}

			<DaysTrips />

			{showPlan && p ? (
				<DayPlanCard plan={p} today={today} goalWords={goalWords} />
			) : plan.isPending ? (
				<Card variant="alt" style={styles.placeholder} />
			) : plan.isError && when !== "past" ? (
				<ErrorState
					message="Moosa couldn't load this day's plan. Check your connection and try again."
					onRetry={() => plan.refetch()}
					retrying={plan.isFetching}
				/>
			) : null}

			{when !== "ahead" && day ? <DayTimeline day={day} /> : null}

			{when !== "ahead" && p ? <DayStory plan={p} today={today} /> : null}

			<Group>
				<GroupRow
					tile={{ name: "plus" }}
					title={`Add to ${dayInSentence(selected, today)}`}
					detail={
						when === "ahead"
							? "Something you're planning, and what it could cost"
							: "An event or a purchase Moosa didn't see"
					}
					onPress={addTo}
					chevron
				/>
			</Group>

			{days.loaded && !days.calendar ? (
				<Card style={styles.connect}>
					<Text variant="title">See your days next to your money</Text>
					<Text variant="body" tone="muted">
						Connect your calendar and Moosa places your classes, deadlines and
						late evenings next to what you bought, and plans your days with what
						they usually cost.
					</Text>
					<Button
						label="Connect your calendar"
						onPress={() =>
							router.push({
								pathname: "/connection/[source]",
								params: { source: "calendar" },
							})
						}
					/>
				</Card>
			) : null}

			<Section title="What your days do to your money">
				{/* #272: the habit Moosa nudges about, with when it will. */}
				{patterns.data?.patterns
					.filter((p) => p.nudgeAt)
					.map((p) => (
						<PatternNudgeCard key={`nudge-${p.id}`} pattern={p} />
					))}
				{insights.data?.insights.map((i) => (
					<InsightCard key={i.id} insight={i} onOpenDay={setPicked} />
				))}
				{insights.isPending ? (
					<Card variant="alt" style={styles.insightPlaceholder} />
				) : null}
				{insights.data && insights.data.insights.length === 0 ? (
					<Card variant="alt">
						<Text variant="body" tone="muted">
							Moosa needs a few more days of your calendar and purchases to see
							what your days do to your money.
						</Text>
					</Card>
				) : null}
				{insights.isError ? (
					<ErrorState
						message="Moosa couldn't read your days just now."
						onRetry={() => insights.refetch()}
						retrying={insights.isFetching}
					/>
				) : null}
				{answers > 0 ? (
					<View style={styles.all}>
						<Group>
							<GroupRow
								tile={{ name: "point.3.connected.trianglepath.dotted" }}
								title="Everything Moosa found"
								detail={`${answers} ${answers === 1 ? "link" : "links"} between your days and your money`}
								onPress={() => router.push("/day-patterns")}
								chevron
							/>
						</Group>
					</View>
				) : null}
			</Section>
		</Screen>
	);
}

const styles = StyleSheet.create({
	placeholder: { height: 280 },
	insightPlaceholder: { height: 180 },
	connect: { gap: space.md },
	all: { marginTop: space.xs },
});
