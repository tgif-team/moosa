import type { TodayResponse } from "@moosa/shared";
import { useIsFocused } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import Animated, { css } from "react-native-reanimated";
import { ProfileButton } from "@/components/settings/ProfileButton";
import {
	BigNumber,
	Hero,
	PillTabs,
	RollingNumber,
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
import { settled } from "@/lib/haptics";
import { cssEaseOut, timing } from "@/lib/motion";
import { contextCopy } from "@/lib/purchase-context-copy";
import { revealDue } from "@/lib/reveal";
import { useRevealed } from "@/lib/reveal-store";
import { REVIEW_DAYS, type ReviewDay } from "@/lib/review";
import { space } from "@/lib/theme";
import { dayCardCopy } from "@/lib/today-copy";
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
	const { revealed, markRevealed } = useRevealed();
	// Yesterday is where the score counts up, and that depends on what the
	// phone remembers. It answers in a few milliseconds; until then the number
	// waits, so it never shows finished first and then starts again from 0.
	const known = revealed !== undefined || day !== "Yesterday";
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
			{/* Keyed on the reviewed date: another day is a new view, simply
			    there. Only a change within one day moves. */}
			{review && known ? (
				review.score === null || review.tier === null ? (
					<Learning key={review.date} review={review} day={day} />
				) : (
					<Scored
						key={review.date}
						review={review}
						day={day}
						score={review.score}
						tier={review.tier}
						revealed={revealed}
						onRevealed={markRevealed}
					/>
				)
			) : (
				<Waiting day={day} loading={loading || !known} />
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
				animated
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
	revealed,
	onRevealed,
}: {
	review: TodayResponse;
	day: DaySelection;
	score: number;
	tier: NonNullable<TodayResponse["tier"]>;
	/** The day this phone last revealed (lib/reveal-store). */
	revealed: string | null | undefined;
	onRevealed: (date: string) => void;
}) {
	const inFront = useIsFocused();
	const moment = { selection: day, date: review.date, revealed };
	const due = revealDue({ ...moment, inFront });
	// A reveal that is owed while another screen covers Today waits at 0. So
	// coming back (the swipe from Demo controls, say) never shows the finished
	// score for a moment before the count starts.
	const waiting = !inFront && revealDue({ ...moment, inFront: true });
	// Each reveal mounts the number and the bar again, to count up from 0. It
	// is decided while rendering, so the first thing drawn is already the
	// count and never the finished score. `marking` holds the gap until the
	// phone has the date, so one reveal cannot start twice.
	const [reveals, setReveals] = useState(0);
	const [marking, setMarking] = useState(false);
	if (due && !marking) {
		setMarking(true);
		setReveals(reveals + 1);
	}
	if (!due && marking) setMarking(false);
	const { date, provisional } = review;
	useEffect(() => {
		if (marking) onRevealed(date);
	}, [marking, onRevealed, date]);
	// The finish: the last answer landing while Today is watched. No haptic
	// for a day that settled somewhere else, or was settled when it appeared.
	const wasProvisional = useRef(provisional);
	useEffect(() => {
		if (wasProvisional.current && !provisional && inFront) settled();
		wasProvisional.current = provisional;
	}, [provisional, inFront]);
	const countFrom = reveals > 0 ? 0 : undefined;
	// Waiting is its own mount, so the number is at 0 at once and does not
	// roll down to it.
	const play = waiting ? "waiting" : reveals;
	const shown = waiting ? 0 : score;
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
					<RollingNumber
						key={play}
						value={shown}
						unit="/100"
						countFrom={countFrom}
						unfinished={provisional}
						onDark
					/>
				</View>
				<ScoreTag provisional={provisional} early={review.stage === "early"} />
			</View>
			<ScoreBar
				key={play}
				value={scoreFraction(shown)}
				tone={tierTone(tier.key)}
				animated
				countFrom={countFrom}
				onDark
				accessibilityLabel="Score"
			/>
			<View style={styles.stats}>
				{spent ? <MoneyStat label="Spent" money={spent} /> : null}
				{room ? (
					<MoneyStat label={dayCardCopy.roomToday} money={room.amount} />
				) : null}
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

// The tag beside the number. "For now" leaves by fading where it stands: its
// place is kept for as long as this day stays in the hero, so nothing moves
// when the score settles. An early score's tag fades in on the same spot;
// it is the wider of the two, so it is the one that sizes the place and "for
// now" lies over it.
function ScoreTag({
	provisional,
	early,
}: {
	provisional: boolean;
	early: boolean;
}) {
	const [held, setHeld] = useState(provisional);
	if (provisional && !held) setHeld(true);
	if (!held) return early ? <Tag variant="soft" label="early score" /> : null;
	return (
		<View>
			{early ? (
				<Animated.View
					accessibilityElementsHidden={provisional}
					importantForAccessibility={
						provisional ? "no-hide-descendants" : "auto"
					}
					style={[fades.shown, provisional && fades.gone]}
				>
					<Tag variant="soft" label="early score" />
				</Animated.View>
			) : null}
			<Animated.View
				accessibilityElementsHidden={!provisional}
				importantForAccessibility={provisional ? "auto" : "no-hide-descendants"}
				style={[fades.shown, early && styles.over, !provisional && fades.gone]}
			>
				<Tag variant="soft" label={contextCopy.forNow} />
			</Animated.View>
		</View>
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

// Reanimated's own stylesheet: it knows the transition properties.
const fades = css.create({
	shown: {
		opacity: 1,
		transitionProperty: "opacity",
		transitionDuration: timing.fade.duration,
		transitionTimingFunction: cssEaseOut,
	},
	gone: { opacity: 0 },
});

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
	// "For now" over the early tag's place, from its bottom right corner.
	over: { position: "absolute", right: 0, bottom: 0 },
	stats: { flexDirection: "row", gap: space.xl, marginTop: space.lg },
});
