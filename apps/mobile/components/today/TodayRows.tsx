import type { TodayResponse } from "@moosa/shared";
import { useRouter } from "expo-router";
import { StyleSheet, View } from "react-native";
import { untilWords } from "@/components/money/SafeToSpend";
import { Group, GroupRow, ScoreBar } from "@/components/ui";
import { formatSigned, useSafeToSpend } from "@/lib/balance";
import { movedRows, signed } from "@/lib/daily-start";
import { checkInCard } from "@/lib/display";
import { useBudget } from "@/lib/money";
import { space } from "@/lib/theme";
import {
	goalsLine,
	historyHref,
	leadGoal,
	moneyLine,
	moneyTitle,
} from "@/lib/today-flow";
import { type DaySelection, dayLabel } from "@/lib/week";

/**
 * Under Moosa's line (#237): three quiet rows for whoever wants more.
 * What moved it opens the score sheet (#266, #315); the goals row opens
 * Goals; the day's money opens the money history. One line each. The day's
 * plan lives on Your days (#268), not here (#315: Today stays calm).
 */
export function TodayRows({
	review,
	day,
}: {
	review: TodayResponse;
	day: DaySelection;
}) {
	const router = useRouter();
	const label = dayLabel(day);
	// #315: the two biggest movers, by name and points ("Wolt −11, …").
	const moved = movedRows(review)
		.slice(0, 2)
		.map((r) => `${r.title.split(",")[0]} ${signed(r.points)}`)
		.join(", ");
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
			{review.score !== null ? (
				<Group>
					<GroupRow
						title="What moved it"
						detail={moved || "Nothing: a typical day"}
						// #266: the same sheet as the big number, one place for the why.
						onPress={() => router.push({ pathname: "/score", params: { day } })}
						chevron
					/>
				</Group>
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

const styles = StyleSheet.create({
	rows: { gap: space.rowGap },
	bar: { width: 56, marginRight: space.sm },
});
