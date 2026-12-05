import type { TodayResponse } from "@moosa/shared";
import { StyleSheet, View } from "react-native";
import { ProfileButton } from "@/components/settings/ProfileButton";
import {
	BigNumber,
	Hero,
	PillTabs,
	ScoreBar,
	Stat,
	Tag,
	Text,
} from "@/components/ui";
import {
	type formatMoney,
	learningFraction,
	scoreFraction,
	splitMoney,
	sumMoney,
	tierTone,
} from "@/lib/display";
import { contextCopy } from "@/lib/purchase-context-copy";
import { REVIEW_DAYS, type ReviewDay } from "@/lib/review";
import { space } from "@/lib/theme";
import {
	type DaySelection,
	dayHeading,
	dayLabel,
	isReviewDay,
} from "@/lib/week";

export type ScoreHeroProps = {
	/** Yesterday, Today, or an older day picked from the week. */
	day: DaySelection;
	onDayChange: (day: ReviewDay) => void;
	/** Undefined while the day is loading or when it failed to load. */
	review?: TodayResponse;
	loading: boolean;
};

export function ScoreHero({
	day,
	onDayChange,
	review,
	loading,
}: ScoreHeroProps) {
	return (
		<Hero>
			<View style={styles.top}>
				<PillTabs
					options={REVIEW_DAYS}
					value={isReviewDay(day) ? day : null}
					onChange={onDayChange}
					onDark
				/>
				<ProfileButton />
			</View>
			{review ? (
				review.score === null || review.tier === null ? (
					<Learning review={review} day={day} />
				) : (
					<Scored
						review={review}
						day={day}
						score={review.score}
						tier={review.tier}
					/>
				)
			) : (
				<Waiting day={day} loading={loading} />
			)}
		</Hero>
	);
}

// The glow stays while the number area shows a soft placeholder: no spinner
// on the hero (docs/DESIGN.md, States).
function Waiting({ day, loading }: { day: DaySelection; loading: boolean }) {
	return (
		<>
			<Text variant="title" tone="onDark" style={styles.title}>
				{dayLabel(day)}
			</Text>
			{loading ? (
				<>
					<View style={styles.score}>
						<BigNumber value="" onDark loading />
					</View>
					<ScoreBar value={0} onDark accessibilityLabel="Score, loading" />
				</>
			) : null}
		</>
	);
}

// No score yet, and never a made-up one: the hero counts the days instead.
function Learning({
	review,
	day: selection,
}: {
	review: TodayResponse;
	day: DaySelection;
}) {
	const { daysCounted, daysNeeded, purchasesCounted, purchasesNeeded } =
		review.learning;
	const day = Math.min(daysCounted, daysNeeded);
	return (
		<>
			<DayHeading day={selection} />
			<Text
				variant="title"
				tone="onDark"
				style={isReviewDay(selection) ? styles.title : null}
			>
				Learning you
			</Text>
			<View style={styles.score}>
				<BigNumber value={String(day)} unit={`of ${daysNeeded} days`} onDark />
			</View>
			<ScoreBar
				value={learningFraction(day, daysNeeded)}
				onDark
				accessibilityLabel="Learning progress"
			/>
			<View style={styles.stats}>
				<Stat
					label="Purchases so far"
					value={String(Math.min(purchasesCounted, purchasesNeeded))}
					unit={`of ${purchasesNeeded}`}
					onDark
				/>
			</View>
		</>
	);
}

function Scored({
	review,
	day,
	score,
	tier,
}: {
	review: TodayResponse;
	day: DaySelection;
	score: number;
	tier: NonNullable<TodayResponse["tier"]>;
}) {
	// The room and days left are for the day after the reviewed one, so an
	// older day leaves them out.
	const room = isReviewDay(day) ? review.todaysRoom : null;
	// Flexible spending only: rent and bills are not part of the day's rhythm.
	// A day with none still shows "0 Ft" when the currency is known, so the row
	// keeps its shape from day to day.
	const spent =
		sumMoney(review.timeline.filter((t) => !t.fixedCost).map((t) => t.money)) ??
		(review.todaysRoom
			? { amount: "0", currency: review.todaysRoom.amount.currency }
			: null);
	return (
		<>
			<DayHeading day={day} />
			<Text
				variant="title"
				tone="onDark"
				style={isReviewDay(day) ? styles.title : null}
			>
				{tier.label}
			</Text>
			<View style={[styles.score, styles.scoreRow]}>
				<View style={styles.number}>
					<BigNumber value={String(score)} unit="/100" onDark />
				</View>
				{review.provisional ? (
					<Tag variant="soft" label={contextCopy.forNow} />
				) : review.stage === "early" ? (
					<Tag variant="soft" label="early score" />
				) : null}
			</View>
			<ScoreBar
				value={scoreFraction(score)}
				tone={tierTone(tier.key)}
				onDark
				accessibilityLabel="Score"
			/>
			<View style={styles.stats}>
				{spent ? <MoneyStat label="Spent" money={spent} /> : null}
				{room ? <MoneyStat label="Room today" money={room.amount} /> : null}
				{room ? (
					<Stat
						label="Days left"
						value={String(room.daysLeft)}
						unit={room.daysLeft === 1 ? "day" : "days"}
						onDark
					/>
				) : null}
			</View>
		</>
	);
}

// An older day picked from the week is named above the title ("Wednesday
// 2 Dec"), since no pill says which day this is.
function DayHeading({ day }: { day: DaySelection }) {
	if (isReviewDay(day)) return null;
	return (
		<Text variant="label" tone="onDarkMuted" style={styles.heading}>
			{dayHeading(day)}
		</Text>
	);
}

function MoneyStat({
	label,
	money,
}: {
	label: string;
	money: Parameters<typeof formatMoney>[0];
}) {
	const { value, unit } = splitMoney(money);
	return <Stat label={label} value={value} unit={unit} onDark />;
}

const styles = StyleSheet.create({
	top: {
		flexDirection: "row",
		justifyContent: "space-between",
		alignItems: "center",
	},
	title: { marginTop: space.xxl },
	// The heading takes the title's place below the pills; the title follows.
	heading: { marginTop: space.xxl, marginBottom: space.xs },
	score: { marginTop: space.lg, marginBottom: space.sm },
	scoreRow: {
		flexDirection: "row",
		justifyContent: "space-between",
		alignItems: "flex-end",
		gap: space.md,
	},
	number: { flexShrink: 1 },
	stats: { flexDirection: "row", gap: space.xl, marginTop: space.lg },
});
