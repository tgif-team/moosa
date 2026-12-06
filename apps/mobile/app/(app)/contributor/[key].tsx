import type { ContributorKey, TodayResponse } from "@moosa/shared";
import { useLocalSearchParams, useRouter } from "expo-router";
import { StyleSheet, View } from "react-native";
import {
	BigNumber,
	GlassSheet,
	ListRow,
	Loading,
	OnDark,
	ScoreBar,
	Section,
	Tag,
	Text,
} from "@/components/ui";
import {
	biggestPull,
	contextChips,
	contributorLabel,
	formatTime,
	keepAmountsTogether,
	localDate,
	scoreFraction,
	subjectWords,
	tierTone,
} from "@/lib/display";
import { dayFrom, useReviewToday } from "@/lib/review";
import { space } from "@/lib/theme";
import { breakdownCopy, breakdownTags, weightLine } from "@/lib/today-copy";
import { type DaySelection, dateOf } from "@/lib/week";

type Item = TodayResponse["timeline"][number];

// One contributor of a day's score, in a glass panel over Today (#106): its
// number and bar, the whole reason, how much it counts, and the purchases
// behind it. A purchase closes the panel first, so it opens over Today and not
// under the glass. Reads the day the row was on from the review already
// loaded for Today.
export default function ContributorPanel() {
	const { key, day } = useLocalSearchParams<{
		key: ContributorKey;
		day: DaySelection;
	}>();
	const router = useRouter();
	const review = dayFrom(
		useReviewToday().data,
		dateOf(day ?? "Yesterday", localDate(new Date())),
	);
	const c = review?.contributors.find((x) => x.key === key);

	if (!review || !c) {
		return (
			<GlassSheet>
				<Loading delay={400} />
			</GlassSheet>
		);
	}

	const label = contributorLabel(c.key);
	const pull = biggestPull(review.contributors);
	const tag = pull?.key === c.key ? breakdownTags[pull.direction] : null;
	const tone = review.tier ? tierTone(review.tier.key) : undefined;
	// The day's purchases behind it, newest first, as in the Purchases list.
	const ids = new Set(c.transactionIds);
	const purchases = review.timeline.filter((t) => ids.has(t.id)).reverse();
	const tags = goalTags(review.goalCheckIns);

	return (
		<GlassSheet
			header={
				<View style={styles.head}>
					<View style={styles.top}>
						<View style={styles.name}>
							<Text variant="title" accessibilityRole="header">
								{label}
							</Text>
							{tag ? <Tag label={tag} variant="soft" /> : null}
						</View>
						{c.value === null ? (
							<Text variant="amount" tone="muted">
								{breakdownCopy.notCounted}
							</Text>
						) : (
							<BigNumber
								value={String(c.value)}
								unit="/100"
								size="figure"
								onDark
							/>
						)}
					</View>
					{c.value === null ? null : (
						<ScoreBar
							value={scoreFraction(c.value)}
							tone={tone}
							onDark
							accessibilityLabel={label}
						/>
					)}
				</View>
			}
		>
			{(close) => (
				<>
					<View style={styles.about}>
						<Text variant="body">{keepAmountsTogether(c.reason)}</Text>
						{c.value === null ? null : (
							<Text variant="label">{weightLine(c.weight)}</Text>
						)}
					</View>
					{purchases.length > 0 ? (
						<Section title={breakdownCopy.purchases}>
							{/* The rows Today's Purchases list uses: white, ink text. */}
							<OnDark.Provider value={false}>
								{purchases.map((item) => {
									const goal = tags.get(item.id);
									const tagged = item.fixedCost || goal !== undefined;
									return (
										<ListRow
											key={item.id}
											title={item.merchantName ?? item.merchantRaw}
											subtitle={subtitle(item, tagged ? 1 : 2)}
											money={item.money}
											onPress={() =>
												close(() =>
													router.push({
														pathname: "/transaction/[id]",
														params: { id: item.id },
													}),
												)
											}
											trailing={
												item.fixedCost ? (
													<Tag variant="soft" label="fixed cost" />
												) : goal ? (
													<Tag label={goal} />
												) : undefined
											}
										/>
									);
								})}
							</OnDark.Provider>
						</Section>
					) : (
						<Text variant="body" tone="muted">
							{breakdownCopy.noPurchases}
						</Text>
					)}
				</>
			)}
		</GlassSheet>
	);
}

// The same tag and subtitle a purchase gets in the day timeline
// (components/days/DayTimeline.tsx), so a purchase looks the same in both.
function goalTags(checkIns: TodayResponse["goalCheckIns"]) {
	const tags = new Map<string, string>();
	for (const c of checkIns) {
		if (c.type === "save_toward") continue;
		const label = c.type === "limit" ? subjectWords(c.subject) : "swap";
		for (const id of c.transactionIds) if (!tags.has(id)) tags.set(id, label);
	}
	return tags;
}

function subtitle(item: Item, chips: number): string {
	const facts = contextChips(item.context).slice(0, chips);
	if (item.context.timeOfDay !== null)
		facts.unshift(formatTime(item.occurredAt));
	return facts.join(", ");
}

const styles = StyleSheet.create({
	head: { gap: space.md },
	top: {
		flexDirection: "row",
		alignItems: "center",
		justifyContent: "space-between",
		gap: space.md,
	},
	name: {
		flexDirection: "row",
		alignItems: "center",
		gap: space.sm,
		flexShrink: 1,
	},
	about: { gap: space.sm },
});
