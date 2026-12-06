import type { PeriodSummary } from "@moosa/shared";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { TeachEntry } from "@/components/money/TeachEntry";
import { Breakdown } from "@/components/period/Breakdown";
import { PeriodBars } from "@/components/period/PeriodBars";
import { DaysList, Friends, RowList } from "@/components/period/PeriodLists";
import { RangePicker } from "@/components/period/RangePicker";
import { ProfileButton } from "@/components/settings/ProfileButton";
import {
	BigNumber,
	Card,
	ErrorState,
	Hero,
	ListRow,
	Loading,
	PillTabs,
	Screen,
	Section,
	Stat,
	Text,
} from "@/components/ui";
import { localDate, splitMoney } from "@/lib/display";
import { openMoosa, useMoosaContext } from "@/lib/moosa-context";
import { usePeriod, usePeriodStory } from "@/lib/period";
import {
	canShift,
	moneyParams,
	type Period,
	periodDates,
	periodFromParams,
	periodOf,
	periodTitle,
	shiftPeriod,
} from "@/lib/period-dates";
import { space } from "@/lib/theme";

// The Money tab (#238): your money over any period: a day, a week, a month or any range,
// understood in five seconds: what went out against the usual, where, what
// was impulse, what came in, and why.

const UNITS = ["Day", "Week", "Month", "Custom"] as const;
type UnitLabel = (typeof UNITS)[number];
const unitOf = (l: UnitLabel) => l.toLowerCase() as Period["unit"];
const labelOf = (u: Period["unit"]) =>
	UNITS.find((l) => unitOf(l) === u) ?? "Week";

const money = (m: { amount: string; currency: string }) => {
	const s = splitMoney(m);
	return `${s.value} ${s.unit}`;
};

function deltaLine(s: PeriodSummary): string {
	if (!s.usual) return "Moosa is still learning your usual";
	if (!s.delta || s.delta.sign === "same")
		return `About the same as ${s.usual.against}`;
	const arrow = s.delta.sign === "up" ? "▲" : "▼";
	const word = s.delta.sign === "up" ? "more" : "less";
	return `${arrow} ${money(s.delta)} ${word} than ${s.usual.against}`;
}

/** One line of "why" at the top of a section, in Moosa's words. */
function Why({ text }: { text: string | null }) {
	if (!text) return null;
	return <Text variant="body">{text}</Text>;
}

export default function MoneyScreen() {
	const router = useRouter();
	const params = useLocalSearchParams<{
		unit?: string;
		from?: string;
		to?: string;
	}>();
	const today = localDate(new Date());
	const [period, setPeriod] = useState<Period>(() =>
		periodFromParams(params, today),
	);
	const [picking, setPicking] = useState(false);
	const query = usePeriod(period);
	const s = query.data;
	const story = usePeriodStory(period, s !== undefined && s.purchases > 0);
	const stale = query.isPlaceholderData;

	// The period lives in the route too, so a link or Ask Moosa can name it.
	useEffect(() => {
		router.setParams(moneyParams(period));
	}, [period, router]);

	const title = periodTitle(period, today);
	const dates = periodDates(period, today);
	const back = canShift(period, -1, today);
	const forward = canShift(period, 1, today);
	const amount = s ? splitMoney(s.spent) : null;
	const headline = story.data?.text ?? s?.why.headline ?? null;
	const inCount = s?.moneyIn.rows.length ?? 0;
	// Moosa, opened from the dock or from here, knows the period on screen.
	const viewing = {
		screen: "money" as const,
		label: title,
		...(period.unit === "day" && { date: period.from }),
	};
	useMoosaContext(viewing);

	const pick = (label: UnitLabel) => {
		const unit = unitOf(label);
		if (unit === "custom") {
			setPicking(true);
			return;
		}
		setPicking(false);
		// Keep the place: the week of the day you were on, that week's month.
		const anchor = [period.to, today].sort()[0] as string;
		setPeriod(periodOf(unit, unit === period.unit ? today : anchor));
	};

	const sections = s ?? null;

	return (
		<Screen
			refresh={{
				refreshing: query.isRefetching && !stale,
				onRefresh: () => {
					query.refetch();
					story.refetch();
				},
			}}
			hero={
				<Hero height={300}>
					<View style={styles.top}>
						<PillTabs
							options={UNITS}
							value={picking ? "Custom" : labelOf(period.unit)}
							onChange={pick}
							onDark
						/>
						<ProfileButton />
					</View>
					<View style={styles.switcher}>
						<Pressable
							onPress={() => setPeriod(shiftPeriod(period, -1))}
							disabled={!back}
							hitSlop={14}
							accessibilityRole="button"
							accessibilityLabel="Earlier"
							style={styles.arrow}
						>
							<Text
								variant="figure"
								tone={back ? "onDark" : "onDarkMuted"}
								style={!back && styles.off}
							>
								‹
							</Text>
						</Pressable>
						<View style={styles.name}>
							<Text variant="title" tone="onDark" accessibilityRole="header">
								{title}
							</Text>
							<Text variant="label" tone="onDarkMuted">
								{dates}
							</Text>
						</View>
						<Pressable
							onPress={() => setPeriod(shiftPeriod(period, 1))}
							disabled={!forward}
							hitSlop={14}
							accessibilityRole="button"
							accessibilityLabel="Later"
							style={styles.arrow}
						>
							<Text
								variant="figure"
								tone={forward ? "onDark" : "onDarkMuted"}
								style={!forward && styles.off}
							>
								›
							</Text>
						</Pressable>
					</View>
					<View style={[styles.figure, stale && styles.stale]}>
						{amount ? (
							<BigNumber value={amount.value} unit={amount.unit} onDark />
						) : (
							<BigNumber value="" onDark loading={query.isPending} />
						)}
						<Text variant="body" tone="onDarkMuted">
							{s ? `spent · ${deltaLine(s)}` : " "}
						</Text>
					</View>
					{s ? (
						<View style={[styles.stats, stale && styles.stale]}>
							<Stat label="Came in" {...splitMoney(s.in)} onDark />
							<Stat label="Unplanned" {...splitMoney(s.impulse.total)} onDark />
							<Stat label="Rent & bills" {...splitMoney(s.fixed)} onDark />
						</View>
					) : null}
				</Hero>
			}
		>
			{picking ? (
				<View style={styles.picker}>
					<RangePicker
						initial={period}
						today={today}
						onCancel={() => setPicking(false)}
						onPick={(p) => {
							setPicking(false);
							setPeriod(p);
						}}
					/>
				</View>
			) : null}
			<TeachEntry />
			{query.isError && !s ? (
				<ErrorState
					message="This period didn't load. Try again?"
					onRetry={() => query.refetch()}
					retrying={query.isRefetching}
				/>
			) : !sections ? (
				<Loading label="Adding up your money…" />
			) : sections.purchases === 0 && inCount === 0 ? (
				<Card style={styles.card}>
					<Text variant="body">
						{`Nothing went out or came in ${period.unit === "day" ? "on this day" : "in this period"}.`}
					</Text>
				</Card>
			) : (
				<View style={[styles.body, stale && styles.stale]}>
					{headline ? (
						<Card variant="highlight" style={styles.card}>
							<Text variant="body">{headline}</Text>
						</Card>
					) : null}

					{sections.purchases > 0 && sections.bars.length > 1 ? (
						<Section
							title={
								sections.barUnit === "week" ? "Week by week" : "Day by day"
							}
						>
							<Card style={styles.card}>
								<Why text={sections.why.days} />
								<PeriodBars
									summary={sections}
									onOpen={(b) =>
										setPeriod(
											b.from === b.to
												? periodOf("day", b.from)
												: periodOf("week", b.from),
										)
									}
								/>
							</Card>
						</Section>
					) : null}

					{sections.categories.length > 0 ? (
						<Section title="Where it went">
							<Card style={styles.card}>
								<Why text={sections.why.categories} />
								<Breakdown
									categories={sections.categories}
									learning={sections.usual === null}
								/>
							</Card>
						</Section>
					) : null}

					{sections.purchases > 0 ? (
						<Section title="Unplanned">
							<Why text={sections.why.impulse} />
							<RowList
								rows={sections.impulse.rows.map((r) => ({
									row: r.row,
									note: r.reason,
								}))}
								today={today}
							/>
						</Section>
					) : null}

					{sections.biggest.length > 1 ? (
						<Section title="Biggest">
							<RowList
								rows={sections.biggest.map((row) => ({ row }))}
								today={today}
							/>
						</Section>
					) : null}

					{inCount > 0 ? (
						<Section title="Money in">
							<Card style={styles.card}>
								<Why text={sections.why.moneyIn} />
								{sections.moneyIn.bySource.map((x) => (
									<View key={x.label} style={styles.line}>
										<Text variant="amount" style={styles.flex}>
											{x.label}
										</Text>
										<Text variant="amount">{money(x.money)}</Text>
									</View>
								))}
							</Card>
							<RowList
								rows={sections.moneyIn.rows.slice(0, 5).map((row) => ({ row }))}
								today={today}
							/>
						</Section>
					) : null}

					{sections.friends.people.length > 0 ? (
						<Section title="With friends">
							<Card style={styles.card}>
								<Why text={sections.why.friends} />
								<View style={styles.statRow}>
									<Stat
										label="You sent"
										{...splitMoney(sections.friends.sent)}
									/>
									<Stat
										label="Came back"
										{...splitMoney(sections.friends.back)}
									/>
								</View>
							</Card>
							<Friends friends={sections.friends} />
						</Section>
					) : null}

					<Section title="Everything, day by day">
						<DaysList days={sections.days} today={today} />
					</Section>

					<Section title="Moosa">
						<ListRow
							title={`Ask Moosa about ${title === "Today" || title === "Yesterday" ? title.toLowerCase() : title}`}
							subtitle="It knows this period's numbers and your days"
							onPress={() => openMoosa(viewing, sections.ask)}
						/>
					</Section>
				</View>
			)}
		</Screen>
	);
}

const styles = StyleSheet.create({
	top: {
		flexDirection: "row",
		alignItems: "center",
		justifyContent: "space-between",
		gap: space.sm,
	},
	switcher: {
		flexDirection: "row",
		alignItems: "center",
		marginTop: space.xl,
	},
	arrow: { width: 36, alignItems: "center" },
	off: { opacity: 0.35 },
	name: { flex: 1, alignItems: "center", gap: 2 },
	figure: { marginTop: space.lg, gap: space.xs },
	stats: { flexDirection: "row", gap: space.lg, marginTop: space.xl },
	stale: { opacity: 0.55 },
	body: { gap: space.rowGap },
	picker: { marginTop: space.lg },
	card: { gap: space.md },
	line: { flexDirection: "row", alignItems: "baseline", gap: space.sm },
	flex: { flex: 1 },
	statRow: { flexDirection: "row", gap: space.lg },
});
