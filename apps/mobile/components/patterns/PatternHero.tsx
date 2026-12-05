import type { Pattern } from "@moosa/shared";
import { Animated, StyleSheet, View } from "react-native";
import { ProfileButton } from "@/components/settings/ProfileButton";
import { BigNumber, Hero, Logo, ScoreBar, Stat, Text } from "@/components/ui";
import {
	occasions,
	patternCount,
	patternFraction,
	patternKind,
	patternSummary,
	patternTitle,
	weeklyAbout,
} from "@/lib/patterns";
import { HERO_HEIGHT, space } from "@/lib/theme";
import { OccasionBar } from "./OccasionBar";

const LEAD_HEIGHT = 300;

export type PatternHeroProps = {
	/** The pattern the tab is on; null while loading or when there is none. */
	pattern: Pattern | null;
	/** What the hero says without a pattern ("Learning you"). */
	title: string;
	loading: boolean;
	/** 0..1: the words fade back in when the lead changes. */
	fade: Animated.Value;
};

// The one loud thing on the tab: how often it happened, as the hero number.
// The name sits above it and two quiet facts below, the same order as the
// score on Today. No tier colour: the bar is the brand gradient, so the
// count never reads as a verdict.
export function PatternHero({
	pattern,
	title,
	loading,
	fade,
}: PatternHeroProps) {
	return (
		<Hero height={pattern || loading ? LEAD_HEIGHT : HERO_HEIGHT / 2}>
			<View style={styles.top}>
				<Logo onDark size={28} />
				<ProfileButton />
			</View>
			<Animated.View style={{ opacity: fade }}>
				{pattern ? (
					<Lead pattern={pattern} />
				) : loading ? (
					// The glow stays while the number area shows a soft placeholder:
					// no spinner on the hero (docs/DESIGN.md, States).
					<>
						<View style={[styles.title, styles.count]}>
							<BigNumber value="" onDark loading />
						</View>
						<ScoreBar value={0} onDark accessibilityLabel="Patterns, loading" />
					</>
				) : (
					<Text
						variant="title"
						tone="onDark"
						accessibilityRole="header"
						style={styles.title}
					>
						{title}
					</Text>
				)}
			</Animated.View>
		</Hero>
	);
}

function Lead({ pattern }: { pattern: Pattern }) {
	const count = patternCount(pattern);
	const weekly = weeklyAbout(pattern.weeklyCost);
	const segments = occasions(pattern);
	return (
		<>
			{/* What kind of situation it is (#96), so switching patterns visibly
			    changes the hero. A quiet line, never a colour of its own. */}
			<Text variant="label" tone="onDarkMuted" style={styles.kind}>
				{patternKind(pattern.situation)}
			</Text>
			<Text
				variant="title"
				tone="onDark"
				numberOfLines={2}
				accessibilityRole="header"
				style={styles.named}
			>
				{patternTitle(pattern)}
			</Text>
			{/* Read out once, as a sentence, not as a number and then a bar. */}
			<View accessible accessibilityLabel={patternSummary(pattern)}>
				<View style={styles.count}>
					<BigNumber value={count.value} unit={count.unit} onDark />
				</View>
				{/* One segment per occasion (#96); too many to tell apart falls
				    back to the plain bar. */}
				{segments ? (
					<OccasionBar filled={segments} onDark />
				) : (
					<ScoreBar value={patternFraction(pattern)} onDark />
				)}
			</View>
			{weekly || pattern.typicalTime ? (
				<View style={styles.stats}>
					{weekly ? (
						<Stat
							label="Each week, about"
							value={weekly.value}
							unit={weekly.unit}
							onDark
						/>
					) : null}
					{pattern.typicalTime ? (
						<Stat label="Usually around" value={pattern.typicalTime} onDark />
					) : null}
				</View>
			) : null}
		</>
	);
}

const styles = StyleSheet.create({
	top: {
		flexDirection: "row",
		alignItems: "center",
		justifyContent: "space-between",
	},
	title: { marginTop: space.xxl },
	kind: { marginTop: space.xxl },
	named: { marginTop: space.xs },
	count: { marginTop: space.md, marginBottom: space.sm },
	stats: { flexDirection: "row", gap: space.xl, marginTop: space.lg },
});
