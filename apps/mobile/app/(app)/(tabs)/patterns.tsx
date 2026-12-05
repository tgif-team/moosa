import { useFocusEffect } from "expo-router";
import { type ComponentRef, useCallback, useRef, useState } from "react";
import {
	AccessibilityInfo,
	Alert,
	Animated,
	Easing,
	type ScrollView,
	StyleSheet,
} from "react-native";
import { AlsoNoticed } from "@/components/patterns/AlsoNoticed";
import { EvidenceDays } from "@/components/patterns/EvidenceDays";
import { PatternAnswers } from "@/components/patterns/PatternAnswers";
import { PatternHero } from "@/components/patterns/PatternHero";
import { SetAside } from "@/components/patterns/SetAside";
import { Card, Empty, ErrorState, Screen, Text } from "@/components/ui";
import { errorText, LATER } from "@/lib/connections-data";
import { useGoals } from "@/lib/goals";
import { useReduceMotion } from "@/lib/motion";
import {
	coveringGoal,
	emptyCopy,
	patternState,
	patternTitle,
	pickLead,
} from "@/lib/patterns";
import { usePatterns, usePatternVerdict } from "@/lib/patterns-data";
import { space } from "@/lib/theme";

// Patterns (#68): the situations that keep coming before the same spending.
// One pattern leads the tab: its count is the hero number, its days and the
// one question sit under it. The others are single rows at the bottom, and a
// tap makes one of them the lead. Which one leads is `pickLead`'s call.
export default function Patterns() {
	const query = usePatterns();
	const goals = useGoals().data ?? [];
	const verdict = usePatternVerdict();
	const [chosen, setChosen] = useState<string | null>(null);
	// The pattern just answered "Fine for me", while Undo is on offer.
	const [setAside, setSetAside] = useState<{
		id: string;
		category: string;
	} | null>(null);

	const patterns = query.data?.patterns ?? [];
	const lead = pickLead(patterns, goals, chosen);
	const others = lead ? patterns.filter((p) => p.id !== lead.id) : [];

	// The spinner belongs to the pull only; a background refetch stays quiet.
	const [pulled, setPulled] = useState(false);
	const refresh = {
		refreshing: pulled,
		onRefresh: () => {
			setPulled(true);
			query.refetch().finally(() => setPulled(false));
		},
	};
	// Coming back to the tab refetches, so a pattern from purchases that
	// arrived meanwhile shows up. The first focus is the mount, which fetches.
	// A chosen pattern that got its goal while you were away (saved from the
	// sheet, which lands on Goals) lets go of the lead, so the tab moves on to
	// the next open question. Read from a ref: only coming back does this, not
	// tapping a pattern that already has a goal.
	const { refetch } = query;
	const mounted = useRef(false);
	const settled = useRef(false);
	settled.current =
		chosen !== null &&
		lead?.id === chosen &&
		patternState(lead, goals) === "covered";
	useFocusEffect(
		useCallback(() => {
			if (mounted.current) {
				refetch({ cancelRefetch: false });
				if (settled.current) setChosen(null);
			}
			mounted.current = true;
			// Undo is offered until you leave the tab.
			return () => setSetAside(null);
		}, [refetch]),
	);

	// Choosing another pattern: back to the top, and its words fade in. With
	// Reduce Motion on they are simply there.
	const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
	const fade = useRef(new Animated.Value(1)).current;
	const reduced = useReduceMotion();
	function choose(id: string) {
		scroll.current?.scrollTo({ y: 0, animated: false });
		setChosen(id);
		// The hero changes out of sight of where the tap was: say what it shows.
		const next = patterns.find((p) => p.id === id);
		if (next) AccessibilityInfo.announceForAccessibility(patternTitle(next));
		if (reduced) return;
		fade.setValue(0);
		Animated.timing(fade, {
			toValue: 1,
			duration: 180,
			easing: Easing.out(Easing.cubic),
			useNativeDriver: true,
		}).start();
	}

	function fine(p: { id: string; category: string }) {
		verdict.mutate(
			{ id: p.id, verdict: "fine" },
			{
				onSuccess: () => setSetAside({ id: p.id, category: p.category }),
				onError: (e) =>
					Alert.alert("Couldn't save your answer", errorText(e, LATER)),
			},
		);
	}

	const undoing = verdict.isPending && verdict.variables?.verdict === "none";
	function undo() {
		if (!setAside || undoing) return;
		const { id } = setAside;
		verdict.mutate(
			{ id, verdict: "none" },
			{
				onSuccess: () => {
					setSetAside(null);
					// It comes back where it was: on top, asking again.
					choose(id);
				},
				onError: (e) => Alert.alert("Couldn't undo that", errorText(e, LATER)),
			},
		);
	}

	const copy = emptyCopy(query.data?.learning ?? false);
	return (
		<Screen
			scrollRef={scroll}
			refresh={refresh}
			hero={
				<PatternHero
					pattern={lead}
					title={query.data ? copy.title : "Patterns"}
					loading={query.isPending}
					fade={fade}
				/>
			}
		>
			{query.isError ? (
				<ErrorState
					message={
						query.data
							? "Your patterns couldn't refresh. This is the last list Moosa has."
							: "Moosa couldn't load your patterns. Check your connection and try again."
					}
					onRetry={() => query.refetch()}
					retrying={query.isFetching}
				/>
			) : null}
			{setAside ? (
				<SetAside
					category={setAside.category}
					onUndo={undo}
					undoing={undoing}
				/>
			) : null}
			{lead ? (
				<Animated.View style={[styles.lead, { opacity: fade }]}>
					{/* Training-day and hard-day food (#145): the kind words and the
					    option for next time, with where the option comes from. */}
					{lead.care ? (
						<Card style={styles.care}>
							<Text variant="body">{lead.sentence}</Text>
							<Text variant="caption" tone="muted">
								{lead.care.option.sourceNote}
							</Text>
						</Card>
					) : null}
					{/* Keyed, so "Show all" starts closed again for another pattern. */}
					<EvidenceDays key={lead.id} days={lead.evidence} />
					<PatternAnswers
						pattern={lead}
						state={patternState(lead, goals)}
						goal={coveringGoal(goals, lead)}
						// Answering keeps this pattern on top while its sheet is open,
						// and after it is closed without saving.
						onDraft={() => setChosen(lead.id)}
						onFine={() => fine(lead)}
						saving={
							verdict.isPending &&
							verdict.variables?.id === lead.id &&
							verdict.variables.verdict === "fine"
						}
					/>
				</Animated.View>
			) : query.data ? (
				<Empty title={copy.body} />
			) : query.isPending ? (
				<>
					<Card variant="alt" style={styles.placeholderShort} />
					<Card variant="alt" style={styles.placeholderShort} />
					<Card variant="alt" style={styles.placeholderTall} />
				</>
			) : null}
			<AlsoNoticed patterns={others} goals={goals} onChoose={choose} />
		</Screen>
	);
}

const styles = StyleSheet.create({
	// The body's own row gap, kept inside the fading wrapper.
	lead: { gap: space.rowGap },
	care: { gap: space.sm },
	placeholderShort: { height: 72 },
	placeholderTall: { height: 160 },
});
