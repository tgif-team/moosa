import { useLocalSearchParams, useRouter } from "expo-router";
import { StyleSheet, View } from "react-native";
import Animated from "react-native-reanimated";
import { untilWords } from "@/components/money/SafeToSpend";
import { MovedList } from "@/components/start/MovedList";
import { useDayQuestions } from "@/components/today/DayCard";
import {
	BigNumber,
	Button,
	GlassSheet,
	Group,
	GroupRow,
	Icon,
	Loading,
	Tag,
	Text,
} from "@/components/ui";
import { formatSigned, useSafeToSpend } from "@/lib/balance";
import { useBreakdown } from "@/lib/breakdown";
import { gapLine, movedRows, satOutLine, todayMoves } from "@/lib/daily-start";
import {
	formatMoney,
	keepAmountsTogether,
	localDate,
	splitInsight,
	tierTone,
} from "@/lib/display";
import { useGoals } from "@/lib/goals";
import { openMoosa } from "@/lib/moosa-context";
import { fadeIn } from "@/lib/motion";
import { dayFrom, useReviewToday } from "@/lib/review";
import { askLine, lateLine, sheetTitle } from "@/lib/score-sheet";
import { colors, space } from "@/lib/theme";
import { type DaySelection, dateOf, dayHeading, isReviewDay } from "@/lib/week";

/**
 * How a day's score came together (#266, made useful in #315), one tap
 * from the big number on Today. Against your typical day (60): what pulled
 * it down and what lifted it, each led by the real purchase and its points;
 * then what you could do today to move it. Parts that didn't count are one
 * quiet line.
 */
export default function ScoreSheet() {
	const { day } = useLocalSearchParams<{ day: DaySelection }>();
	const router = useRouter();
	const picked = day ?? "Yesterday";
	const date = dateOf(picked, localDate(new Date()));
	const review = dayFrom(useReviewToday().data, date);
	const help = useBreakdown(review?.score != null ? date : undefined).data;
	const safe = useSafeToSpend().data;
	const goals = useGoals().data;
	const toSort = useDayQuestions();

	if (!review || review.score === null) {
		return (
			<GlassSheet variant="full">
				<Loading delay={400} />
			</GlassSheet>
		);
	}

	const label = isReviewDay(picked) ? picked : dayHeading(picked);
	const tone = review.tier ? tierTone(review.tier.key) : undefined;
	const rows = movedRows(review);
	const down = rows.filter((r) => r.points < 0);
	const up = rows.filter((r) => r.points > 0);
	const counted = review.contributors.some((c) => c.value !== null);
	// What would have helped most: the engine's own maths (#266).
	const helped =
		help?.parts
			.map((p) => p.help)
			.filter((h) => h !== null)
			.sort((a, b) => b.gain - a.gain)[0] ?? null;
	// Only yesterday's and today's sheets look ahead; an older day is past.
	const ahead = picked === "Yesterday" || picked === "Today";
	const moves = ahead
		? todayMoves({
				tip: picked === "Yesterday" ? splitInsight(review.insight).tip : null,
				room: review.todaysRoom
					? {
							label: review.todaysRoom.label,
							amount: formatMoney(review.todaysRoom.amount),
						}
					: null,
				safe: safe?.perDay
					? { amount: formatSigned(safe.perDay), until: untilWords(safe) }
					: null,
				counted,
				hasGoals: (goals?.length ?? 0) > 0,
				toSort,
			})
		: [];
	const quiet = satOutLine(review.contributors);
	const late = lateLine(review);

	return (
		<GlassSheet
			variant="full"
			header={
				<View style={styles.head}>
					<Text variant="title" accessibilityRole="header">
						{sheetTitle(label)}
					</Text>
					<View style={styles.scoreRow}>
						<BigNumber
							value={String(review.score)}
							unit="/100"
							size="figure"
							onDark
						/>
						{review.tier ? <Tag label={review.tier.label} tone={tone} /> : null}
					</View>
					<Text variant="body" tone="onDark">
						{gapLine(review.score, rows.length > 0)}
					</Text>
				</View>
			}
		>
			{(close) => {
				const open = (id: string) =>
					close(() =>
						router.push({ pathname: "/transaction/[id]", params: { id } }),
					);
				return (
					<View style={styles.body}>
						{down.length > 0 ? (
							<View style={styles.section}>
								<Text variant="label">Pulled it down</Text>
								<MovedList rows={down} onOpen={open} />
								{helped ? (
									<Animated.View entering={fadeIn} style={styles.help}>
										<Icon
											name="sparkles"
											size={14}
											weight="semibold"
											color={colors.peach}
										/>
										<Text variant="label" style={styles.grow}>
											{keepAmountsTogether(helped.text)}
										</Text>
									</Animated.View>
								) : null}
							</View>
						) : null}
						{up.length > 0 ? (
							<View style={styles.section}>
								<Text variant="label">Lifted it</Text>
								<MovedList rows={up} onOpen={open} />
							</View>
						) : null}
						{!counted ? (
							<Text variant="body" tone="onDarkMuted">
								A quiet day with nothing to measure is neutral, never a reward.
							</Text>
						) : null}
						{moves.length > 0 ? (
							<View style={styles.section}>
								<Text variant="label">
									{counted ? "Move today's score" : "Make today count"}
								</Text>
								<Group>
									{moves.map((m) => (
										<GroupRow
											key={m.title}
											title={keepAmountsTogether(m.title)}
											detail={keepAmountsTogether(m.detail)}
											onPress={
												m.href
													? () => close(() => router.push(m.href as "/goals"))
													: undefined
											}
											chevron={m.href !== null}
										/>
									))}
								</Group>
							</View>
						) : null}
						{late ? <Text variant="label">{late}</Text> : null}
						{quiet ? (
							<Text variant="label" tone="faint">
								{quiet}
							</Text>
						) : null}
						<Button
							label="Ask Moosa about this day"
							variant="secondary"
							onPress={() =>
								close(() =>
									openMoosa(
										{ screen: "day", label, date },
										askLine(label, review.score as number),
									),
								)
							}
						/>
					</View>
				);
			}}
		</GlassSheet>
	);
}

const styles = StyleSheet.create({
	head: { gap: space.sm },
	scoreRow: {
		flexDirection: "row",
		alignItems: "flex-end",
		justifyContent: "space-between",
		gap: space.md,
	},
	body: { gap: space.xl },
	section: { gap: space.sm },
	grow: { flex: 1 },
	help: {
		flexDirection: "row",
		alignItems: "flex-start",
		gap: space.sm,
		paddingHorizontal: space.xs,
	},
});
