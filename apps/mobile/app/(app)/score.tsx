import type { TodayResponse } from "@moosa/shared";
import { useLocalSearchParams, useRouter } from "expo-router";
import { StyleSheet, View } from "react-native";
import Animated from "react-native-reanimated";
import {
	BigNumber,
	Button,
	GlassSheet,
	Icon,
	ListRow,
	Loading,
	OnDark,
	ScoreBar,
	SplitBar,
	SplitSwatch,
	Tag,
	Text,
} from "@/components/ui";
import { useBreakdown } from "@/lib/breakdown";
import {
	contributorLabel,
	formatTime,
	keepAmountsTogether,
	localDate,
	scoreFraction,
	tierTone,
} from "@/lib/display";
import { openMoosa } from "@/lib/moosa-context";
import { fadeIn } from "@/lib/motion";
import { dayFrom, useReviewToday } from "@/lib/review";
import {
	askLine,
	helpFor,
	lateLine,
	satOut,
	sheetParts,
	sheetTitle,
	weightWords,
} from "@/lib/score-sheet";
import { colors, space } from "@/lib/theme";
import { type DaySelection, dateOf, dayHeading, isReviewDay } from "@/lib/week";

type Item = TodayResponse["timeline"][number];

/**
 * How a day's score came together (#266), one tap from the big number on
 * Today. It opens on the review Today already has, so it is there at once;
 * what would have helped (the engine's own maths) fades in when it lands.
 */
export default function ScoreSheet() {
	const { day } = useLocalSearchParams<{ day: DaySelection }>();
	const router = useRouter();
	const picked = day ?? "Yesterday";
	const date = dateOf(picked, localDate(new Date()));
	const review = dayFrom(useReviewToday().data, date);
	const help = useBreakdown(review?.score != null ? date : undefined).data;

	if (!review || review.score === null) {
		return (
			<GlassSheet variant="full">
				<Loading delay={400} />
			</GlassSheet>
		);
	}

	const label = isReviewDay(picked) ? picked : dayHeading(picked);
	const tone = review.tier ? tierTone(review.tier.key) : undefined;
	const parts = sheetParts(review.contributors, review.score);
	const out = satOut(review.contributors);
	const byId = new Map(review.timeline.map((t) => [t.id, t]));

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
					<SplitBar
						shares={parts.map((p) => p.share)}
						tone={tone}
						onDark
						accessibilityLabel={`Score ${review.score}, made of ${parts
							.map((p) => contributorLabel(p.key))
							.join(", ")}`}
					/>
				</View>
			}
		>
			{(close) => (
				<>
					{parts.map((p, i) => {
						const name = contributorLabel(p.key);
						const behind = p.transactionIds
							.map((id) => byId.get(id))
							.filter((t): t is Item => t !== undefined)
							.reverse();
						const helped = helpFor(help, p.key);
						return (
							<View key={p.key} style={styles.part}>
								<View style={styles.partTop}>
									<SplitSwatch index={i} tone={tone} />
									<Text variant="amount" style={styles.grow}>
										{name}
									</Text>
									<Text variant="label">{weightWords(p.weight)}</Text>
									<BigNumber
										value={String(p.value)}
										unit="/100"
										size="stat"
										onDark
									/>
								</View>
								<ScoreBar
									value={scoreFraction(p.value)}
									tone={tone}
									onDark
									accessibilityLabel={name}
								/>
								<Text variant="body">{keepAmountsTogether(p.reason)}</Text>
								{behind.length > 0 ? (
									<OnDark.Provider value={false}>
										<View style={styles.rows}>
											{behind.map((t) => (
												<ListRow
													key={t.id}
													title={t.merchantName ?? t.merchantRaw}
													subtitle={
														t.context.timeOfDay !== null
															? formatTime(t.occurredAt)
															: undefined
													}
													money={t.money}
													onPress={() =>
														close(() =>
															router.push({
																pathname: "/transaction/[id]",
																params: { id: t.id },
															}),
														)
													}
												/>
											))}
										</View>
									</OnDark.Provider>
								) : null}
								{helped ? (
									<Animated.View entering={fadeIn} style={styles.help}>
										<Icon
											name="sparkles"
											size={14}
											weight="semibold"
											color={colors.peach}
										/>
										<Text variant="body" style={styles.grow}>
											{keepAmountsTogether(helped.text)}
										</Text>
									</Animated.View>
								) : null}
							</View>
						);
					})}
					{lateLine(review) ? (
						<Text variant="label">{lateLine(review)}</Text>
					) : null}
					{out.map((line) => (
						<Text key={line} variant="label">
							{line}
						</Text>
					))}
					<View style={styles.ask}>
						<Button
							label="Ask Moosa about this day"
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
				</>
			)}
		</GlassSheet>
	);
}

const styles = StyleSheet.create({
	head: { gap: space.md },
	scoreRow: {
		flexDirection: "row",
		alignItems: "flex-end",
		justifyContent: "space-between",
		gap: space.md,
	},
	part: { gap: space.sm, marginBottom: space.xl },
	partTop: { flexDirection: "row", alignItems: "center", gap: space.sm },
	grow: { flex: 1 },
	rows: { gap: space.rowGap },
	help: {
		flexDirection: "row",
		alignItems: "flex-start",
		gap: space.sm,
		paddingTop: space.xs,
	},
	ask: { marginTop: space.lg },
});
