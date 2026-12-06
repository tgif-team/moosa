import type { TodayResponse } from "@moosa/shared";
import { useRouter } from "expo-router";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import Animated from "react-native-reanimated";
import { untilWords } from "@/components/money/SafeToSpend";
import { Group, GroupRow, Icon, ScoreBar } from "@/components/ui";
import { formatSigned, useSafeToSpend } from "@/lib/balance";
import { biggestPull, checkInCard } from "@/lib/display";
import { useBudget } from "@/lib/money";
import { fadeIn } from "@/lib/motion";
import { colors, space } from "@/lib/theme";
import { pullLine } from "@/lib/today-copy";
import {
	goalsLine,
	historyHref,
	leadGoal,
	moneyLine,
	moneyTitle,
} from "@/lib/today-flow";
import { type DaySelection, dayLabel } from "@/lib/week";
import { Contributors } from "./Contributors";

/**
 * Under Moosa's line (#237): three quiet rows for whoever wants more.
 * What shaped it opens the breakdown in place; the goals row opens Goals;
 * the day's money opens the money history. One line each, no figures
 * that need explaining.
 */
export function TodayRows({
	review,
	day,
}: {
	review: TodayResponse;
	day: DaySelection;
}) {
	const router = useRouter();
	const [shaped, setShaped] = useState(false);
	const label = dayLabel(day);
	const pull = biggestPull(review.contributors);
	const lead = leadGoal(review.goalCheckIns);
	const bar = lead ? checkInCard(lead, label).bar : null;
	const budget = useBudget().data;
	const month = monthLeft(budget);
	// #270: with a balance, the day's money ends on what's safe to spend.
	const safe = useSafeToSpend().data;
	const safeLine = safe?.perDay
		? `${formatSigned(safe.perDay)} a day safe to spend ${untilWords(safe)}`
		: null;
	return (
		<View style={styles.rows}>
			{review.contributors.length > 0 ? (
				<>
					<Group>
						<GroupRow
							title="What shaped it"
							detail={pull ? pullLine(pull.key, pull.direction) : undefined}
							onPress={() => setShaped((open) => !open)}
							accessibilityLabel={`What shaped the score, ${shaped ? "open" : "closed"}`}
							trailing={<ChevronTurn open={shaped} />}
						/>
					</Group>
					{shaped ? (
						<Animated.View entering={fadeIn}>
							<Contributors
								contributors={review.contributors}
								tier={review.tier}
								day={day}
							/>
						</Animated.View>
					) : null}
				</>
			) : null}
			<Group>
				{lead ? (
					<GroupRow
						title="Your goals"
						detail={goalsLine(review.goalCheckIns, label) ?? undefined}
						onPress={() => router.push("/goals")}
						trailing={
							bar ? (
								<View style={styles.bar}>
									<ScoreBar
										value={bar.value}
										lead={bar.lead}
										rest={bar.rest}
										accessibilityLabel="Goal progress"
									/>
								</View>
							) : undefined
						}
						chevron
					/>
				) : (
					<GroupRow
						title="Set your first goal"
						detail="Tell Moosa what you'd like to change, in your own words."
						onPress={() => router.push("/goals")}
						chevron
					/>
				)}
				<GroupRow
					title={moneyTitle(label)}
					detail={
						safeLine
							? `${moneyLine(review.timeline, null)}\n${safeLine}`
							: moneyLine(review.timeline, month)
					}
					onPress={() => router.navigate(historyHref(review.date))}
					chevron
				/>
			</Group>
		</View>
	);
}

/** The budget's month in one figure, or null without a budget. */
function monthLeft(
	budget: ReturnType<typeof useBudget>["data"],
): Parameters<typeof moneyLine>[1] {
	if (!budget?.monthly) return null;
	const { monthly, spent } = budget;
	const leftCents =
		Math.round(Number(monthly.amount) * 100) -
		(spent && spent.currency === monthly.currency
			? Math.round(Number(spent.amount) * 100)
			: 0);
	return {
		left: {
			amount: (Math.abs(leftCents) / 100).toFixed(2),
			currency: monthly.currency,
		},
		over: leftCents < 0,
	};
}

function ChevronTurn({ open }: { open: boolean }) {
	return (
		<View style={open ? styles.turned : null}>
			<Icon
				name="chevron.right"
				size={13}
				weight="semibold"
				color={colors.textFaint}
			/>
		</View>
	);
}

const styles = StyleSheet.create({
	rows: { gap: space.rowGap },
	bar: { width: 56, marginRight: space.sm },
	turned: { transform: [{ rotate: "90deg" }] },
});
