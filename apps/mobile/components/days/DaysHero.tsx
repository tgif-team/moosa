import type { Day } from "@moosa/shared";
import { useEffect, useRef } from "react";
import { FlatList, Pressable, StyleSheet, View } from "react-native";
import { ProfileButton } from "@/components/settings/ProfileButton";
import { Hero, Logo, Stat, Text } from "@/components/ui";
import {
	dayLine,
	dayNumber,
	hoursWords,
	stripBars,
	weekdayInitial,
} from "@/lib/days";
import { dayName, planBars, whenOf } from "@/lib/days-plan";
import { formatMoney, splitMoney } from "@/lib/display";
import { alpha, colors, radius, space } from "@/lib/theme";

const HEIGHT = 384;
const UP = 54;
const DOWN = 40;
const BAR = 8;
/** One day's column. About two weeks fit across a phone. */
const COL = 26;
/** Columns ahead of today shown when the strip opens (tomorrow and a little more). */
const OPEN_AHEAD = 3;

export type DaysHeroProps = {
	/** Newest first, the week ahead included. */
	days: Day[];
	selected: string | null;
	onSelect: (date: string) => void;
	today: string;
	/** False with no calendar: the strip shows the money side only. */
	calendar: boolean;
	loading: boolean;
	/** Older days are on their way or there are more to load. */
	onOlder: () => void;
	loadingOlder: boolean;
};

// The one loud thing on the screen (#239, #268): your days and your money
// side by side, from the first day Moosa has to a week ahead. Each column
// is a day: the time it had booked rises above the line, what you spent
// hangs below it. A day ahead is drawn in outline: what is booked and what
// the plan expects. A past day you planned keeps the plan's outline behind
// what you really spent, so plan against actual reads at a glance. Swipe
// right for older days; they load as you go.
export function DaysHero({
	days,
	selected,
	onSelect,
	today,
	calendar,
	loading,
	onOlder,
	loadingOlder,
}: DaysHeroProps) {
	const list = useRef<FlatList<Day>>(null);
	const day = days.find((d) => d.date === selected) ?? null;
	const bars = new Map(stripBars(days).map((b) => [b.date, b]));
	const planned = planBars(days);
	const when = day ? whenOf(day.date, today) : "past";
	const spent = day ? splitMoney(day.spent) : null;
	const expected = day?.plan ? splitMoney(day.plan.expected) : null;
	const line = day ? heroLine(day, when) : "";
	const aheadCount = days.filter((d) => d.date > today).length;

	// Open with today near the right edge and a few days ahead in view.
	const opened = useRef(false);
	useEffect(() => {
		if (opened.current || !days.length) return;
		opened.current = true;
		const offset = Math.max(0, aheadCount - OPEN_AHEAD) * COL;
		requestAnimationFrame(() =>
			list.current?.scrollToOffset({ offset, animated: false }),
		);
	}, [days.length, aheadCount]);

	function backToToday() {
		onSelect(today);
		list.current?.scrollToOffset({
			offset: Math.max(0, aheadCount - OPEN_AHEAD) * COL,
			animated: true,
		});
	}

	return (
		<Hero height={HEIGHT}>
			<View style={styles.top}>
				<Logo onDark size={28} />
				<ProfileButton />
			</View>
			<View style={styles.titleRow}>
				<Text
					variant="title"
					tone="onDark"
					accessibilityRole="header"
					style={styles.title}
				>
					{day ? dayName(day.date, today) : "Your days"}
				</Text>
				{day && day.date !== today ? (
					<Pressable
						accessibilityRole="button"
						accessibilityLabel="Back to today"
						onPress={backToToday}
						hitSlop={10}
						style={({ pressed }) => [
							styles.todayPill,
							pressed && styles.pressed,
						]}
					>
						<Text variant="tag" tone="onDark">
							Today
						</Text>
					</Pressable>
				) : null}
			</View>
			<View style={styles.stats}>
				<Stat
					label="Booked"
					value={day && calendar ? hoursWords(day.bookedHours) : "–"}
					onDark
				/>
				{when === "ahead" ? (
					<Stat
						label="Plan expects"
						value={expected?.value ?? "–"}
						unit={expected?.unit}
						onDark
						align="right"
					/>
				) : (
					<Stat
						label={when === "today" ? "Spent so far" : "Spent"}
						value={spent?.value ?? "–"}
						unit={spent?.unit}
						onDark
						align="right"
					/>
				)}
			</View>
			<Text
				variant="label"
				tone="onDarkMuted"
				numberOfLines={1}
				style={styles.line}
			>
				{loading ? " " : line || " "}
			</Text>
			<View style={styles.strip}>
				<View style={styles.axis} pointerEvents="none" />
				<FlatList
					ref={list}
					data={days}
					keyExtractor={(d) => d.date}
					horizontal
					// Newest on the right; swiping right goes back in time.
					inverted
					showsHorizontalScrollIndicator={false}
					getItemLayout={(_, index) => ({
						length: COL,
						offset: COL * index,
						index,
					})}
					onEndReached={onOlder}
					onEndReachedThreshold={1.5}
					initialNumToRender={20}
					accessibilityRole="tablist"
					accessibilityLabel="Your days, swipe for older ones"
					ListFooterComponent={
						loadingOlder ? <View style={styles.more} /> : undefined
					}
					renderItem={({ item: d }) => {
						const b = bars.get(d.date);
						const on = d.date === selected;
						const ahead = d.date > today;
						const plan = planned.get(d.date) ?? 0;
						const label = `${dayName(d.date, today)}: ${calendar ? `${hoursWords(d.bookedHours)} booked, ` : ""}${ahead ? (d.plan ? `plan expects ${formatMoney(d.plan.expected)}` : "nothing planned") : `${formatMoney(d.spent)} spent${d.plan?.set ? `, plan was ${formatMoney(d.plan.expected)}` : ""}`}`;
						return (
							<Pressable
								accessibilityRole="tab"
								accessibilityState={{ selected: on }}
								accessibilityLabel={label}
								onPress={() => onSelect(d.date)}
								style={styles.column}
							>
								{d.date === today ? (
									<View style={styles.now} pointerEvents="none" />
								) : null}
								<View style={styles.up}>
									{calendar && b ? (
										<View
											style={[
												styles.bar,
												{ height: Math.max(b.hours > 0 ? 3 : 0, b.hours * UP) },
												ahead
													? outline(colors.lilac, on)
													: {
															backgroundColor: on
																? colors.lilac
																: alpha(colors.lilac, 0.45),
														},
											]}
										/>
									) : null}
								</View>
								<View style={styles.down}>
									{plan > 0 && (ahead || d.plan?.set) ? (
										<View
											style={[
												styles.bar,
												styles.planBar,
												{ height: Math.max(3, plan * DOWN) },
												outline(colors.peach, on),
											]}
										/>
									) : null}
									{!ahead && b ? (
										<View
											style={[
												styles.bar,
												{
													height: Math.max(b.spent > 0 ? 3 : 0, b.spent * DOWN),
													backgroundColor: on
														? colors.peach
														: alpha(colors.peach, 0.45),
												},
											]}
										/>
									) : null}
								</View>
								<Text
									variant="tag"
									tone={on ? "onDark" : "onDarkMuted"}
									style={styles.initial}
								>
									{weekdayInitial(d.date)}
								</Text>
								<View style={[styles.dot, on && styles.dotOn]}>
									<Text variant="tag" tone={on ? "default" : "onDarkMuted"}>
										{dayNumber(d.date)}
									</Text>
								</View>
							</Pressable>
						);
					}}
				/>
			</View>
			<View style={styles.key} accessibilityElementsHidden>
				{calendar ? (
					<View style={styles.keyItem}>
						<View style={[styles.swatch, { backgroundColor: colors.lilac }]} />
						<Text variant="label" tone="onDarkMuted">
							Booked
						</Text>
					</View>
				) : null}
				<View style={styles.keyItem}>
					<View style={[styles.swatch, { backgroundColor: colors.peach }]} />
					<Text variant="label" tone="onDarkMuted">
						Spent
					</Text>
				</View>
				<View style={styles.keyItem}>
					<View style={[styles.swatch, outline(colors.peach, true)]} />
					<Text variant="label" tone="onDarkMuted">
						Planned
					</Text>
				</View>
			</View>
		</Hero>
	);
}

/** A planned bar: an outline in the day's colour, brighter when chosen. */
function outline(color: string, on: boolean) {
	return {
		borderWidth: 1.5,
		borderColor: on ? color : alpha(color, 0.6),
		backgroundColor: "transparent",
	};
}

/** The quiet line under the numbers. */
function heroLine(day: Day, when: "ahead" | "today" | "past"): string {
	if (when === "ahead") {
		if (!day.plan || day.plan.items === 0) return "Nothing planned yet.";
		const n = day.plan.items;
		return `${n} ${n === 1 ? "thing" : "things"} on the plan${day.plan.set ? "" : ", not set yet"}.`;
	}
	if (when === "past" && day.plan?.set)
		return `You planned about ${formatMoney(day.plan.expected)}.`;
	return dayLine(day);
}

const styles = StyleSheet.create({
	top: {
		flexDirection: "row",
		alignItems: "center",
		justifyContent: "space-between",
	},
	titleRow: {
		flexDirection: "row",
		alignItems: "center",
		justifyContent: "space-between",
		marginTop: space.xl,
	},
	title: { flexShrink: 1 },
	todayPill: {
		paddingHorizontal: space.md,
		paddingVertical: 6,
		borderRadius: radius.pill,
		backgroundColor: colors.onDarkTrack,
	},
	pressed: { opacity: 0.7 },
	stats: { flexDirection: "row", gap: space.xl, marginTop: space.sm },
	line: { marginTop: space.xs },
	strip: { marginTop: space.lg, marginHorizontal: -space.xs },
	axis: {
		position: "absolute",
		left: 0,
		right: 0,
		top: UP + 1,
		height: 1,
		backgroundColor: colors.onDarkLine,
	},
	column: { width: COL, alignItems: "center" },
	now: {
		position: "absolute",
		right: -0.5,
		top: 0,
		height: UP + DOWN + 4,
		width: 1,
		backgroundColor: colors.onDarkLine,
	},
	up: { height: UP, justifyContent: "flex-end", marginBottom: 3 },
	down: { height: DOWN, justifyContent: "flex-start" },
	bar: { width: BAR, borderRadius: BAR / 2 },
	planBar: { position: "absolute", top: 0 },
	initial: { marginTop: space.xs },
	dot: {
		marginTop: 2,
		minWidth: 22,
		height: 22,
		borderRadius: radius.pill,
		alignItems: "center",
		justifyContent: "center",
	},
	dotOn: { backgroundColor: colors.onDark },
	more: { width: COL },
	key: { flexDirection: "row", gap: space.lg, marginTop: space.sm },
	keyItem: { flexDirection: "row", alignItems: "center", gap: space.xs },
	swatch: { width: 8, height: 8, borderRadius: 4 },
});
