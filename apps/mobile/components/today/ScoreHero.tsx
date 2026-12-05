import type { TodayResponse } from "@moosa/shared";
import { useRouter } from "expo-router";
import { Pressable, StyleSheet, View } from "react-native";
import { SettingsButton } from "@/components/settings/SettingsButton";
import {
	BigNumber,
	Hero,
	Logo,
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

export type ScoreHeroProps = {
	day: ReviewDay;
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
	const router = useRouter();
	return (
		<Hero>
			<View style={styles.top}>
				<PillTabs
					options={REVIEW_DAYS}
					value={day}
					onChange={onDayChange}
					onDark
				/>
				<View style={styles.end}>
					<SettingsButton />
					{/* The hidden way into the demo controls: hold the logo. It is not a
					    control of the product, so screen readers only see the logo. */}
					<Pressable
						accessible={false}
						onLongPress={() => router.push("/demo")}
						delayLongPress={500}
						hitSlop={12}
						// The dim is the only sign the hold is being counted.
						style={({ pressed }) => pressed && styles.held}
					>
						<Logo onDark size={28} />
					</Pressable>
				</View>
			</View>
			{review ? (
				review.score === null || review.tier === null ? (
					<Learning review={review} />
				) : (
					<Scored review={review} score={review.score} tier={review.tier} />
				)
			) : (
				<Waiting day={day} loading={loading} />
			)}
		</Hero>
	);
}

// The glow stays while the number area shows a soft placeholder: no spinner
// on the hero (docs/DESIGN.md, States).
function Waiting({ day, loading }: { day: ReviewDay; loading: boolean }) {
	return (
		<>
			<Text variant="title" tone="onDark" style={styles.title}>
				{day}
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
function Learning({ review }: { review: TodayResponse }) {
	const { daysCounted, daysNeeded, purchasesCounted, purchasesNeeded } =
		review.learning;
	const day = Math.min(daysCounted, daysNeeded);
	return (
		<>
			<Text variant="title" tone="onDark" style={styles.title}>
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
	score,
	tier,
}: {
	review: TodayResponse;
	score: number;
	tier: NonNullable<TodayResponse["tier"]>;
}) {
	const room = review.todaysRoom;
	// Flexible spending only: rent and bills are not part of the day's rhythm.
	// A day with none still shows "0 Ft" when the currency is known, so the row
	// keeps its shape from day to day.
	const spent =
		sumMoney(review.timeline.filter((t) => !t.fixedCost).map((t) => t.money)) ??
		(room ? { amount: "0", currency: room.amount.currency } : null);
	return (
		<>
			<Text variant="title" tone="onDark" style={styles.title}>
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
	held: { opacity: 0.6 },
	top: {
		flexDirection: "row",
		justifyContent: "space-between",
		alignItems: "center",
	},
	end: { flexDirection: "row", alignItems: "center", gap: space.md },
	title: { marginTop: space.xxl },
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
