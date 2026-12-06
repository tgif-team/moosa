import { useFocusEffect, useRouter } from "expo-router";
import { Fragment, useCallback, useRef, useState } from "react";
import { Alert, StyleSheet, View } from "react-native";
import { Comparison } from "@/components/days/Comparison";
import { DaysHero } from "@/components/days/DaysHero";
import { DayTimeline } from "@/components/days/DayTimeline";
import { LifePattern } from "@/components/days/LifePattern";
import { PatternNudgeCard } from "@/components/nudges/PatternNudgeCard";
import { SetAside } from "@/components/patterns/SetAside";
import { TextLink } from "@/components/patterns/TextLink";
import {
	Button,
	Card,
	Empty,
	ErrorState,
	Screen,
	Section,
	Text,
} from "@/components/ui";
import { errorText, LATER } from "@/lib/connections-data";
import { daysEmptyCopy, defaultDay } from "@/lib/days";
import { useDays } from "@/lib/days-data";
import { localDate } from "@/lib/display";
import { useGoals } from "@/lib/goals";
import { usePatterns, usePatternVerdict } from "@/lib/patterns-data";
import { base, space } from "@/lib/theme";

type Answered = {
	id: string;
	category: string;
	verdict: "fine" | "not_me";
	/** Where the pattern was, so the way back shows where you tapped. */
	index: number;
};

// Your days (#239): the context layer, visible. The hero puts the last two
// weeks side by side, time booked above the line and money spent below it.
// Under it, the chosen day as a timeline; then what Moosa found that links
// your days to your money, each with the days behind it and your answer.
export default function YourDays() {
	const router = useRouter();
	const days = useDays();
	const patterns = usePatterns();
	const goals = useGoals().data ?? [];
	const verdict = usePatternVerdict();
	const [picked, setPicked] = useState<string | null>(null);
	const [answered, setAnswered] = useState<Answered | null>(null);
	const today = localDate(new Date());

	const list = days.data?.days ?? [];
	const selected =
		picked && list.some((d) => d.date === picked) ? picked : defaultDay(list);
	const day = list.find((d) => d.date === selected) ?? null;
	const comparisons = days.data?.comparisons ?? [];
	const found = patterns.data?.patterns ?? [];
	const calendar = days.data?.calendar ?? false;
	// The day's own patterns lead, so tapping a day shows what it is part of.
	const ordered = [...found].sort(
		(a, b) =>
			Number(day?.patternIds.includes(b.id) ?? false) -
			Number(day?.patternIds.includes(a.id) ?? false),
	);

	const [pulled, setPulled] = useState(false);
	const refresh = {
		refreshing: pulled,
		onRefresh: () => {
			setPulled(true);
			Promise.all([days.refetch(), patterns.refetch()]).finally(() =>
				setPulled(false),
			);
		},
	};
	// Coming back refetches; the first focus is the mount, which fetches.
	const mounted = useRef(false);
	const { refetch: refetchDays } = days;
	const { refetch: refetchPatterns } = patterns;
	useFocusEffect(
		useCallback(() => {
			if (mounted.current) {
				refetchDays({ cancelRefetch: false });
				refetchPatterns({ cancelRefetch: false });
			}
			mounted.current = true;
			// Undo is offered until you leave the tab.
			return () => setAnswered(null);
		}, [refetchDays, refetchPatterns]),
	);

	function answer(p: { id: string; category: string }, v: "fine" | "not_me") {
		const index = ordered.findIndex((o) => o.id === p.id);
		verdict.mutate(
			{ id: p.id, verdict: v },
			{
				onSuccess: () =>
					setAnswered({ id: p.id, category: p.category, verdict: v, index }),
				onError: (e) =>
					Alert.alert("Couldn't save your answer", errorText(e, LATER)),
			},
		);
	}
	const undoing = verdict.isPending && verdict.variables?.verdict === "none";
	function undo() {
		if (!answered || undoing) return;
		verdict.mutate(
			{ id: answered.id, verdict: "none" },
			{
				onSuccess: () => setAnswered(null),
				onError: (e) => Alert.alert("Couldn't undo that", errorText(e, LATER)),
			},
		);
	}
	const savingFor = (id: string) =>
		verdict.isPending &&
		verdict.variables?.id === id &&
		verdict.variables.verdict !== "none"
			? verdict.variables.verdict
			: null;

	// The answered pattern leaves the list; its way back takes its place.
	const shown = answered
		? ordered.filter((p) => p.id !== answered.id)
		: ordered;
	const undoAt = answered ? Math.max(0, answered.index) : null;
	const undoCard = answered ? (
		answered.verdict === "fine" ? (
			<SetAside category={answered.category} onUndo={undo} undoing={undoing} />
		) : (
			<Card variant="alt" style={[base.row, styles.undo]}>
				<View style={styles.undoWords}>
					<Text variant="body" accessibilityLiveRegion="polite">
						Hidden. Moosa won't show that pattern again.
					</Text>
				</View>
				<TextLink label={undoing ? "Undoing…" : "Undo"} onPress={undo} />
			</Card>
		)
	) : null;

	const empty = daysEmptyCopy({
		calendar,
		learning: patterns.data?.learning ?? false,
		patterns: found.length,
		comparisons: comparisons.length,
	});
	const loading = days.isPending;

	return (
		<Screen
			refresh={refresh}
			hero={
				<DaysHero
					days={list}
					selected={selected}
					onSelect={setPicked}
					today={today}
					calendar={calendar}
					loading={loading}
				/>
			}
		>
			{days.isError ? (
				<ErrorState
					message={
						days.data
							? "Your days couldn't refresh. This is the last view Moosa has."
							: "Moosa couldn't load your days. Check your connection and try again."
					}
					onRetry={() => days.refetch()}
					retrying={days.isFetching}
				/>
			) : null}

			{day ? (
				<DayTimeline day={day} />
			) : loading ? (
				<Card variant="alt" style={styles.placeholder} />
			) : null}

			{days.data && !calendar ? (
				<Card style={styles.connect}>
					<Text variant="title">See your days next to your money</Text>
					<Text variant="body" tone="muted">
						Connect your calendar and Moosa places your classes, deadlines and
						late evenings next to what you bought, and tells you what keeps
						coming before your spending.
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
				{comparisons.map((c) => (
					<Comparison
						key={c.id}
						comparison={c}
						onDay={
							day && c.busy.dates.includes(day.date)
								? "busy"
								: day && c.free.dates.includes(day.date)
									? "free"
									: null
						}
					/>
				))}
				{shown.map((p, i) => (
					<Fragment key={p.id}>
						{undoAt === i ? undoCard : null}
						{/* #272: the nudge before it, for patterns Moosa nudges about. */}
						<PatternNudgeCard pattern={p} />
						<LifePattern
							pattern={p}
							goals={goals}
							onDay={day?.patternIds.includes(p.id) ?? false}
							onFine={() => answer(p, "fine")}
							onNotMe={() => answer(p, "not_me")}
							saving={savingFor(p.id)}
						/>
					</Fragment>
				))}
				{undoAt !== null && undoAt >= shown.length ? undoCard : null}
				{empty && days.data && patterns.data ? <Empty title={empty} /> : null}
			</Section>
		</Screen>
	);
}

const styles = StyleSheet.create({
	placeholder: { height: 320 },
	connect: { gap: space.md, marginTop: space.rowGap },
	undo: { gap: space.md, paddingVertical: space.xs },
	undoWords: { flex: 1 },
});
