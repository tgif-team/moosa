import type { Day } from "@moosa/shared";
import { Pressable, StyleSheet, View } from "react-native";
import { ProfileButton } from "@/components/settings/ProfileButton";
import { Hero, Logo, Stat, Text } from "@/components/ui";
import {
	dayLine,
	dayNumber,
	dayTitle,
	hoursWords,
	stripBars,
	weekdayInitial,
} from "@/lib/days";
import { formatMoney, splitMoney } from "@/lib/display";
import { alpha, colors, radius, space } from "@/lib/theme";

const HEIGHT = 384;
const UP = 54;
const DOWN = 40;
const BAR = 8;

export type DaysHeroProps = {
	/** Newest first, as the server sends them. */
	days: Day[];
	selected: string | null;
	onSelect: (date: string) => void;
	today: string;
	/** False with no calendar: the strip shows the money side only. */
	calendar: boolean;
	loading: boolean;
};

// The one loud thing on the screen (#239): your days and your money side by
// side. Each column is a day: the time it had booked rises above the line,
// what you spent hangs below it. Tapping a column opens that day below.
export function DaysHero({
	days,
	selected,
	onSelect,
	today,
	calendar,
	loading,
}: DaysHeroProps) {
	const day = days.find((d) => d.date === selected) ?? null;
	// Oldest on the left, like reading a week.
	const bars = stripBars(days).reverse();
	const spent = day ? splitMoney(day.spent) : null;
	const line = day ? dayLine(day) : "";
	return (
		<Hero height={HEIGHT}>
			<View style={styles.top}>
				<Logo onDark size={28} />
				<ProfileButton />
			</View>
			<Text
				variant="title"
				tone="onDark"
				accessibilityRole="header"
				style={styles.title}
			>
				{day ? dayTitle(day.date, today) : "Your days"}
			</Text>
			<View style={styles.stats}>
				<Stat
					label="Booked"
					value={day && calendar ? hoursWords(day.bookedHours) : "–"}
					onDark
				/>
				<Stat
					label="Spent"
					value={spent?.value ?? "–"}
					unit={spent?.unit}
					onDark
					align="right"
				/>
			</View>
			<Text
				variant="label"
				tone="onDarkMuted"
				numberOfLines={1}
				style={styles.line}
			>
				{loading ? " " : line || " "}
			</Text>
			<View
				style={styles.strip}
				accessibilityRole="tablist"
				accessibilityLabel="The last 14 days"
			>
				<View style={styles.axis} pointerEvents="none" />
				{bars.map((b) => {
					const on = b.date === selected;
					const d = days.find((x) => x.date === b.date);
					const label = d
						? `${dayTitle(d.date, today)}: ${calendar ? `${hoursWords(d.bookedHours)} booked, ` : ""}${formatMoney(d.spent)} spent`
						: b.date;
					return (
						<Pressable
							key={b.date}
							accessibilityRole="tab"
							accessibilityState={{ selected: on }}
							accessibilityLabel={label}
							onPress={() => onSelect(b.date)}
							style={styles.column}
						>
							<View style={styles.up}>
								{calendar ? (
									<View
										style={[
											styles.bar,
											{
												height: Math.max(b.hours > 0 ? 3 : 0, b.hours * UP),
												backgroundColor: on
													? colors.lilac
													: alpha(colors.lilac, 0.45),
											},
										]}
									/>
								) : null}
							</View>
							<View style={styles.down}>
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
							</View>
							<Text
								variant="tag"
								tone={on ? "onDark" : "onDarkMuted"}
								style={styles.initial}
							>
								{weekdayInitial(b.date)}
							</Text>
							<View style={[styles.dot, on && styles.dotOn]}>
								<Text variant="tag" tone={on ? "default" : "onDarkMuted"}>
									{dayNumber(b.date)}
								</Text>
							</View>
						</Pressable>
					);
				})}
			</View>
			<View style={styles.key} accessibilityElementsHidden>
				{calendar ? (
					<View style={styles.keyItem}>
						<View style={[styles.swatch, { backgroundColor: colors.lilac }]} />
						<Text variant="label" tone="onDarkMuted">
							Time booked
						</Text>
					</View>
				) : null}
				<View style={styles.keyItem}>
					<View style={[styles.swatch, { backgroundColor: colors.peach }]} />
					<Text variant="label" tone="onDarkMuted">
						Money spent
					</Text>
				</View>
			</View>
		</Hero>
	);
}

const styles = StyleSheet.create({
	top: {
		flexDirection: "row",
		alignItems: "center",
		justifyContent: "space-between",
	},
	title: { marginTop: space.xl },
	stats: { flexDirection: "row", gap: space.xl, marginTop: space.sm },
	line: { marginTop: space.xs },
	strip: {
		flexDirection: "row",
		marginTop: space.lg,
		justifyContent: "space-between",
	},
	axis: {
		position: "absolute",
		left: 0,
		right: 0,
		top: UP + 1,
		height: 1,
		backgroundColor: colors.onDarkLine,
	},
	column: { flex: 1, alignItems: "center" },
	up: { height: UP, justifyContent: "flex-end", marginBottom: 3 },
	down: { height: DOWN, justifyContent: "flex-start" },
	bar: { width: BAR, borderRadius: BAR / 2 },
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
	key: { flexDirection: "row", gap: space.lg, marginTop: space.sm },
	keyItem: { flexDirection: "row", alignItems: "center", gap: space.xs },
	swatch: { width: 8, height: 8, borderRadius: 4 },
});
