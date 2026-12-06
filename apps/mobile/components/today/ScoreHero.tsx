import type { TodayResponse } from "@moosa/shared";
import { useIsFocused, useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import Animated, { css } from "react-native-reanimated";
import { ProfileButton } from "@/components/settings/ProfileButton";
import {
	BigNumber,
	Hero,
	PillTabs,
	PressScale,
	RollingNumber,
	ScoreBar,
	Tag,
	Text,
} from "@/components/ui";
import { learningFraction, scoreFraction, tierTone } from "@/lib/display";
import { settled, tap } from "@/lib/haptics";
import { cssEaseOut, timing } from "@/lib/motion";
import { contextCopy } from "@/lib/purchase-context-copy";
import { revealDue } from "@/lib/reveal";
import { useRevealed } from "@/lib/reveal-store";
import { REVIEW_DAYS, type ReviewDay } from "@/lib/review";
import { space } from "@/lib/theme";
import {
	type DaySelection,
	dayHeading,
	dayLabel,
	isReviewDay,
} from "@/lib/week";

// The hero grows with its sentence; without the old figures row it needs
// less room than the shared default.
const TODAY_HERO_HEIGHT = 280;

export type ScoreHeroProps = {
	/** Yesterday, Today, or an older day picked from the week. */
	day: DaySelection;
	onDayChange: (day: ReviewDay) => void;
	/** Undefined while the day is loading or when it failed to load. */
	review?: TodayResponse;
	loading: boolean;
	/**
	 * #237: one sentence on why, from the insight. It names the purchase or
	 * goal that moved the day, so the number never stands unexplained.
	 */
	why?: string | null;
};

export function ScoreHero({
	day,
	onDayChange,
	review,
	loading,
	why,
}: ScoreHeroProps) {
	const { revealed, markRevealed } = useRevealed();
	// Yesterday is where the score counts up, and that depends on what the
	// phone remembers. It answers in a few milliseconds; until then the number
	// waits, so it never shows finished first and then starts again from 0.
	const known = revealed !== undefined || day !== "Yesterday";
	return (
		<Hero height={TODAY_HERO_HEIGHT}>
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
					<Learning key={review.date} review={review} day={day} why={why} />
				) : (
					<Scored
						key={review.date}
						review={review}
						day={day}
						score={review.score}
						tier={review.tier}
						revealed={revealed}
						onRevealed={markRevealed}
						why={why}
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
	why,
}: {
	review: TodayResponse;
	day: DaySelection;
	why?: string | null;
}) {
	const { daysCounted, daysNeeded } = review.learning;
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
			<Why text={why} />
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
	why,
}: {
	review: TodayResponse;
	day: DaySelection;
	score: number;
	tier: NonNullable<TodayResponse["tier"]>;
	/** The day this phone last revealed (lib/reveal-store). */
	revealed: string | null | undefined;
	onRevealed: (date: string) => void;
	why?: string | null;
}) {
	const inFront = useIsFocused();
	const router = useRouter();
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
			{/* #266: the number and its bar open how the day scored. */}
			<PressScale
				accessibilityRole="button"
				accessibilityLabel={`Score ${score} of 100, ${tier.label}`}
				accessibilityHint="Opens how the score came together"
				onPress={() => {
					tap();
					router.push({ pathname: "/score", params: { day } });
				}}
			>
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
					<ScoreTag
						provisional={provisional}
						early={review.stage === "early"}
					/>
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
			</PressScale>
			<Why text={why} />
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

// The why sentence under the bar: white for the reading, two lines at
// most so the hero keeps its height from day to day.
function Why({ text }: { text?: string | null }) {
	if (!text) return null;
	return (
		<Text variant="body" tone="onDark" numberOfLines={3} style={styles.why}>
			{text}
		</Text>
	);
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
	why: { marginTop: space.lg, fontSize: 16, lineHeight: 22 },
});
