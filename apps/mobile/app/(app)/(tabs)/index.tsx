import { useFocusEffect } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { PausesLink } from "@/components/pauses/PausesLink";
import { AskMoosaLink } from "@/components/today/AskMoosaLink";
import { Contributors } from "@/components/today/Contributors";
import { GoalCheckIns } from "@/components/today/GoalCheckIns";
import { MoosaCard } from "@/components/today/MoosaCard";
import { ScoreHero } from "@/components/today/ScoreHero";
import { SettleCard } from "@/components/today/SettleCard";
import { Timeline } from "@/components/today/Timeline";
import { Card, ErrorState, Screen, Section, Text } from "@/components/ui";
import { splitInsight } from "@/lib/display";
import { type ReviewDay, useReview } from "@/lib/review";
import { space } from "@/lib/theme";

export default function Today() {
	const [day, setDay] = useState<ReviewDay>("Yesterday");
	const query = useReview(day);
	useReview(day === "Today" ? "Yesterday" : "Today");
	const review = query.data;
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

	return (
		<Screen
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
					<SettleCard review={review} day={day} />
					{review.contributors.length > 0 ? (
						<Section title="What shaped the score">
							<Contributors contributors={review.contributors} />
						</Section>
					) : null}
					{review.goalCheckIns.length > 0 ? (
						<Section title="Your goals">
							<GoalCheckIns checkIns={review.goalCheckIns} day={day} />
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
							<Card variant="alt" style={styles.placeholderTall} />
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
