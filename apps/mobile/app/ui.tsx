import type { Pattern } from "@moosa/shared";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { PatternNudgeCard } from "@/components/nudges/PatternNudgeCard";
import {
	BigNumber,
	Button,
	Card,
	Empty,
	ErrorState,
	Hero,
	ListRow,
	Loading,
	LoadingMark,
	Logo,
	OnDark,
	PillTabs,
	PressScale,
	RollingNumber,
	ScoreBar,
	Screen,
	TabBar,
	Tag,
	Text,
	TextField,
} from "@/components/ui";
import {
	learningFraction,
	scoreFraction,
	scoreTier,
	tierLabel,
} from "@/lib/display";
import { base, colors, radius, space } from "@/lib/theme";

// Design system preview (#19). Every component plus the edge cases from the
// plan's Review Focus. Lives outside (app) so it opens without signing in or running the API.
// Open with moosa:///ui (or exp://<mac-ip>:8081/--/ui in Expo Go).

const RANGES = ["Today", "Week", "Month"] as const;

// The demo's pattern (#272), so the nudge card can be seen without the API.
const SAMPLE_PATTERN: Pattern = {
	id: "00000000-0000-4000-8000-000000000272",
	situation: {
		kind: "long_weekday",
		weekday: "tue",
		timeOfDay: "afternoon",
		label: "long Tuesdays",
	},
	category: "fast_food",
	matched: 5,
	of: 6,
	typicalTime: "17:25",
	usualCost: { amount: "3300.00", currency: "HUF" },
	weeklyCost: { amount: "3300.00", currency: "HUF" },
	evidence: [],
	occasions: [false, true, true, true, true, true].map((happened, i) => ({
		date: `2026-11-0${i + 1}`,
		happened,
	})),
	sentence: "Burger King on 5 of your last 6 long Tuesdays.",
	verdict: "none",
	coveredByGoalId: null,
	uses: ["calendar"],
	shop: "Burger King",
	streak: 5,
	window: { weekday: "tue", time: "17:25" },
};
const BOUNDARY_SCORES = [0, 39, 40, 66, 67, 100];
// Motion (#104): up and down, across a tier, and across a change of digits.
const MOTION_SCORES = [7, 38, 72, 96, 100];

const fakeTabs = {
	state: {
		index: 0,
		routes: [
			{ key: "today", name: "Today" },
			{ key: "goals", name: "Goals" },
			{ key: "me", name: "Me" },
		],
	},
	descriptors: {},
	navigateToTab: () => {},
};

export default function UiPreview() {
	const [range, setRange] = useState<(typeof RANGES)[number]>("Today");
	const [busy, setBusy] = useState(false);
	const [score, setScore] = useState(72);
	// A new run mounts the number and the bars again, so they count up.
	const [run, setRun] = useState(0);
	// The "for now" look (#105): faint until the day settles.
	const [unfinished, setUnfinished] = useState(false);

	const hero = (
		<Hero>
			<View style={styles.heroTop}>
				<PillTabs options={RANGES} value={range} onChange={setRange} onDark />
				<Logo onDark size={28} />
			</View>
			<Text variant="title" tone="onDark" style={styles.greeting}>
				Calm day, Máté.
			</Text>
			<Text variant="body" tone="onDarkMuted">
				You picked a proper meal after the gym.
			</Text>
			<View style={styles.scoreRow}>
				<RollingNumber
					key={run}
					value={score}
					unit="/100"
					countFrom={0}
					unfinished={unfinished}
					onDark
				/>
			</View>
			<ScoreBar
				key={run}
				value={scoreFraction(score)}
				tone={scoreTier(score)}
				animated
				countFrom={0}
				onDark
				accessibilityLabel="Score"
			/>
			<View style={styles.stats}>
				<View>
					<Text variant="label" tone="onDarkMuted">
						Spent today
					</Text>
					<BigNumber size="stat" value={"7 450"} unit="Ft" onDark />
				</View>
				<View>
					<Text variant="label" tone="onDarkMuted">
						Left this week
					</Text>
					<BigNumber size="stat" value={"18 200"} unit="Ft" onDark />
				</View>
				<View>
					<Text variant="label" tone="onDarkMuted">
						Streak
					</Text>
					<BigNumber size="stat" value="4" unit="days" onDark />
				</View>
			</View>
		</Hero>
	);

	return (
		<View style={styles.fill}>
			<Screen hero={hero} tabBar={false} dock={false}>
				<Text variant="caption" tone="muted" style={styles.section}>
					Nudge (#272)
				</Text>
				<PatternNudgeCard pattern={SAMPLE_PATTERN} />
				<Text variant="caption" tone="muted" style={styles.section}>
					Motion
				</Text>
				<Card style={styles.stack}>
					<RollingNumber
						key={run}
						value={score}
						unit="/100"
						countFrom={0}
						unfinished={unfinished}
					/>
					<ScoreBar
						key={`score-${run}`}
						value={scoreFraction(score)}
						tone={scoreTier(score)}
						animated
						countFrom={0}
						accessibilityLabel="Score"
					/>
					<Text variant="label">So far, and of that, today</Text>
					<ScoreBar
						value={scoreFraction(score)}
						lead={scoreFraction(score) * 0.6}
						animated
						accessibilityLabel="Goal so far"
					/>
					<Text variant="label">One side of a choice</Text>
					<ScoreBar
						value={scoreFraction(score)}
						rest
						animated
						accessibilityLabel="Share of a choice"
					/>
					<View style={styles.chips}>
						{MOTION_SCORES.map((s) => (
							<PressScale
								key={s}
								accessibilityRole="button"
								accessibilityLabel={`Set the score to ${s}`}
								onPress={() => setScore(s)}
								style={[base.pill, styles.chip]}
							>
								<Text variant="amount">{s}</Text>
							</PressScale>
						))}
					</View>
					<Button
						variant="secondary"
						label="Count up again"
						onPress={() => setRun((n) => n + 1)}
					/>
					<Button
						variant="secondary"
						label={unfinished ? "Finish the number" : "Make it unfinished"}
						onPress={() => setUnfinished((on) => !on)}
					/>
				</Card>

				<ListRow
					title="Bistro Fresh"
					subtitle="after gym"
					money={{ amount: "2800", currency: "HUF" }}
					trailing={<Tag tone="good" label="good choice" />}
				/>
				<ListRow
					title="BKV"
					subtitle="commute"
					money={{ amount: "450", currency: "HUF" }}
					onPress={() => {}}
				/>
				<ListRow
					title="Wolt"
					subtitle="23:40, deadline night"
					money={{ amount: "4200", currency: "HUF" }}
					trailing={<Tag tone="okay" label="late night" />}
				/>

				<Text variant="caption" tone="muted" style={styles.section}>
					Edge cases
				</Text>
				<ListRow
					title="Szent István Körúti Gyorsétterem és Bisztró"
					subtitle="late lunch between two seminars"
					money={{ amount: "12480.50", currency: "HUF" }}
					trailing={<Tag variant="soft" label="new place" />}
				/>
				<Card>
					<BigNumber value={"1 250 000"} unit="Ft" />
				</Card>
				{BOUNDARY_SCORES.map((s) => {
					const t = scoreTier(s);
					return (
						<Card key={s} style={styles.stack}>
							<View style={styles.between}>
								<Text variant="amount">{s}</Text>
								<Tag tone={t} label={tierLabel(t)} />
							</View>
							<ScoreBar value={scoreFraction(s)} tone={t} />
						</Card>
					);
				})}
				<Card style={styles.stack}>
					<View style={styles.between}>
						<Text variant="title">Learning you</Text>
						<Text variant="label">day 2 of 7</Text>
					</View>
					<ScoreBar value={learningFraction(2)} />
				</Card>
				<Card>
					<BigNumber value="72" unit="/100" loading />
				</Card>

				<Text variant="caption" tone="muted" style={styles.section}>
					Cards
				</Text>
				<Card variant="highlight">
					<Text variant="label" tone="default">
						Trip to Lisbon
					</Text>
					<BigNumber size="stat" value="62" unit="%" />
				</Card>
				<Card variant="alt">
					<Text variant="body">A wider, quieter card.</Text>
				</Card>

				<Text variant="caption" tone="muted" style={styles.section}>
					Buttons and fields
				</Text>
				<Button
					label="Get started"
					loading={busy}
					onPress={() => {
						setBusy(true);
						setTimeout(() => setBusy(false), 1500);
					}}
				/>
				<Button
					variant="secondary"
					label="I already have an account"
					onPress={() => {}}
				/>
				<Button variant="ghost" label="Skip for now" onPress={() => {}} />
				<Button label="Disabled" disabled onPress={() => {}} />
				<TextField label="Email" placeholder="you@example.com" />
				<TextField
					label="Monthly goal"
					defaultValue="abc"
					error="Use a number, like 40 000."
				/>

				<Text variant="caption" tone="muted" style={styles.section}>
					States
				</Text>
				<Card>
					<Loading />
				</Card>
				<Card>
					<Empty
						title="No spending yet today."
						action={{ label: "Add one", onPress: () => {} }}
					/>
				</Card>
				<Card>
					<ErrorState onRetry={() => {}} />
				</Card>
				<Card style={styles.logos}>
					<Logo variant="wordmark" />
					<Logo />
				</Card>

				<Text variant="caption" tone="muted" style={styles.section}>
					Loading moment (#174)
				</Text>
				<Card style={[styles.clip, styles.markRow]}>
					<LoadingMark />
					<LoadingMark size="large" />
				</Card>
				<View style={[styles.night, styles.markRow]}>
					<LoadingMark onDark />
					<LoadingMark size="large" onDark />
				</View>
				<View style={styles.night}>
					<OnDark.Provider value>
						<Loading />
					</OnDark.Provider>
				</View>
			</Screen>
			<TabBar {...fakeTabs} />
		</View>
	);
}

const styles = StyleSheet.create({
	fill: { flex: 1 },
	heroTop: {
		flexDirection: "row",
		justifyContent: "space-between",
		alignItems: "center",
	},
	greeting: { marginTop: space.xxl },
	scoreRow: {
		flexDirection: "row",
		justifyContent: "space-between",
		alignItems: "flex-end",
		marginTop: space.lg,
		marginBottom: space.sm,
	},
	stats: { flexDirection: "row", gap: space.lg, marginTop: space.md },
	section: { marginTop: space.xl, marginBottom: space.xs },
	between: {
		flexDirection: "row",
		justifyContent: "space-between",
		alignItems: "center",
	},
	stack: { gap: space.md },
	chips: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
	chip: {
		minWidth: 56,
		minHeight: 44,
		paddingHorizontal: space.lg,
		alignItems: "center",
		justifyContent: "center",
		backgroundColor: colors.bg,
	},
	logos: { flexDirection: "row", gap: space.xl, alignItems: "center" },
	clip: { overflow: "hidden" },
	// Room for the large mark's glow, which reaches a logo's width past it.
	markRow: {
		flexDirection: "row",
		justifyContent: "space-around",
		alignItems: "center",
		paddingVertical: space.huge * 2,
	},
	night: {
		backgroundColor: colors.ink,
		borderRadius: radius.md,
		overflow: "hidden",
	},
});
