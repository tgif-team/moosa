import { useFocusEffect } from "expo-router";
import { Fragment, useCallback, useState } from "react";
import { Alert, StyleSheet, View } from "react-native";
import { Comparison } from "@/components/days/Comparison";
import { LifePattern } from "@/components/days/LifePattern";
import { SetAside } from "@/components/patterns/SetAside";
import { TextLink } from "@/components/patterns/TextLink";
import {
	Card,
	Empty,
	ErrorState,
	GlassSheet,
	Loading,
	Text,
} from "@/components/ui";
import { errorText, LATER } from "@/lib/connections-data";
import { daysEmptyCopy } from "@/lib/days";
import { useDays } from "@/lib/days-data";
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

// Everything Moosa found between your days and your money (#239, #268),
// behind the few cards on Your days: busy against free days, then each
// pattern with the days behind it and your answer (Yes, help me / Fine for
// me / Not me). An answer can be undone until you close this.
export default function DayPatterns() {
	const days = useDays();
	const patterns = usePatterns();
	const goals = useGoals().data ?? [];
	const verdict = usePatternVerdict();
	const [answered, setAnswered] = useState<Answered | null>(null);
	const found = patterns.data?.patterns ?? [];
	const comparisons = days.comparisons;

	useFocusEffect(useCallback(() => () => setAnswered(null), []));

	function answer(p: { id: string; category: string }, v: "fine" | "not_me") {
		const index = found.findIndex((o) => o.id === p.id);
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

	const shown = answered ? found.filter((p) => p.id !== answered.id) : found;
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
		calendar: days.calendar,
		learning: patterns.data?.learning ?? false,
		patterns: found.length,
		comparisons: comparisons.length,
	});

	return (
		<GlassSheet variant="full" title="What Moosa found">
			<Text variant="body" tone="onDarkMuted">
				What keeps coming before your spending, with the days behind it.
			</Text>
			{patterns.isError && !patterns.data ? (
				<ErrorState
					message="Moosa couldn't load this. Check your connection and try again."
					onRetry={() => patterns.refetch()}
					retrying={patterns.isFetching}
				/>
			) : !patterns.data || !days.loaded ? (
				<Loading delay={400} />
			) : (
				<View style={styles.list}>
					{comparisons.map((c) => (
						<Comparison key={c.id} comparison={c} onDay={null} />
					))}
					{shown.map((p, i) => (
						<Fragment key={p.id}>
							{undoAt === i ? undoCard : null}
							<LifePattern
								pattern={p}
								goals={goals}
								onDay={false}
								onFine={() => answer(p, "fine")}
								onNotMe={() => answer(p, "not_me")}
								saving={savingFor(p.id)}
							/>
						</Fragment>
					))}
					{undoAt !== null && undoAt >= shown.length ? undoCard : null}
					{empty ? <Empty title={empty} /> : null}
				</View>
			)}
		</GlassSheet>
	);
}

const styles = StyleSheet.create({
	list: { gap: space.md },
	undo: { gap: space.md, paddingVertical: space.xs },
	undoWords: { flex: 1 },
});
