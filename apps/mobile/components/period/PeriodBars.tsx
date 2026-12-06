import type { PeriodSummary } from "@moosa/shared";
import { Pressable, StyleSheet, View } from "react-native";
import { Text } from "@/components/ui";
import { splitMoney } from "@/lib/display";
import { daysBetween } from "@/lib/period-dates";
import { colors, radius, space } from "@/lib/theme";

const HEIGHT = 120;
const MIN_BAR = 3;

type Bar = PeriodSummary["bars"][number];

/** "12k" for a bar's top: a whole amount would not fit 31 bars. */
function compact(amount: string, currency: string): string {
	const n = Number(amount);
	if (currency !== "HUF")
		return n >= 1000 ? `${Math.round(n / 100) / 10}k` : String(Math.round(n));
	if (n >= 1_000_000) return `${Math.round(n / 100_000) / 10}M`;
	if (n >= 10_000) return `${Math.round(n / 1000)}k`;
	if (n >= 1000) return `${Math.round(n / 100) / 10}k`;
	return String(Math.round(n));
}

/**
 * Spending per day (or per week past a month), with long and deadline days
 * from the user's own calendar in violet and a line at a usual day. A tap
 * opens that day or week.
 */
export function PeriodBars({
	summary,
	onOpen,
}: {
	summary: PeriodSummary;
	onOpen: (bar: Bar) => void;
}) {
	const { bars, usual, barUnit, through, from } = summary;
	const elapsed = daysBetween(from, through) + 1;
	const perBar =
		usual && elapsed > 0
			? (Number(usual.range.median.amount) / elapsed) *
				(barUnit === "week" ? 7 : 1)
			: null;
	const max = Math.max(
		1,
		perBar ?? 0,
		...bars.map((b) => Number(b.spent.amount)),
	);
	const few = bars.length <= 7;
	const top = bars.reduce<Bar | null>(
		(a, b) => (Number(b.spent.amount) > Number(a?.spent.amount ?? 0) ? b : a),
		null,
	);
	const anyHeavy = bars.some((b) => b.heavy);
	const gap = bars.length > 20 ? 3 : bars.length > 10 ? 5 : 8;
	return (
		<View style={styles.wrap}>
			<View style={[styles.plot, { gap }]}>
				{perBar !== null && perBar > 0 ? (
					<View
						pointerEvents="none"
						style={[styles.usual, { bottom: 18 + (perBar / max) * HEIGHT }]}
					/>
				) : null}
				{bars.map((b) => {
					const value = Number(b.spent.amount);
					const h = value > 0 ? Math.max(MIN_BAR, (value / max) * HEIGHT) : 0;
					const label =
						few || b === top || b.today
							? value > 0
								? compact(b.spent.amount, b.spent.currency)
								: few && !b.future
									? "0"
									: ""
							: "";
					const money = splitMoney(b.spent);
					return (
						<Pressable
							key={b.from}
							disabled={b.future}
							onPress={() => onOpen(b)}
							accessibilityRole="button"
							accessibilityLabel={`${b.from === b.to ? b.from : `${b.from} to ${b.to}`}: ${money.value} ${money.unit}${b.heavy ? ", a long or deadline day" : ""}`}
							style={({ pressed }) => [styles.col, pressed && styles.pressed]}
						>
							<View style={styles.barArea}>
								{label ? (
									<Text
										variant="tag"
										tone={b === top ? "default" : "muted"}
										numberOfLines={1}
										style={styles.amount}
									>
										{label}
									</Text>
								) : null}
								<View
									style={[
										styles.bar,
										{ height: b.future ? HEIGHT * 0.06 : h || 2 },
										b.future
											? styles.future
											: h === 0
												? styles.empty
												: b.heavy
													? styles.heavy
													: styles.plain,
									]}
								/>
							</View>
							<Text
								variant="tag"
								tone={b.today ? "default" : "faint"}
								numberOfLines={1}
								style={styles.day}
							>
								{bars.length > 14 &&
								!few &&
								Number(b.label) % 5 !== 1 &&
								!b.today &&
								barUnit === "day"
									? " "
									: b.label}
							</Text>
						</Pressable>
					);
				})}
			</View>
			{anyHeavy || (perBar ?? 0) > 0 ? (
				<View style={styles.legend}>
					{anyHeavy ? (
						<View style={styles.key}>
							<View style={[styles.swatch, styles.heavy]} />
							<Text variant="label" tone="muted">
								Long or deadline day
							</Text>
						</View>
					) : null}
					{(perBar ?? 0) > 0 ? (
						<View style={styles.key}>
							<View style={styles.dash} />
							<Text variant="label" tone="muted">
								{barUnit === "week" ? "Your usual week" : "Your usual day"}
							</Text>
						</View>
					) : null}
				</View>
			) : null}
		</View>
	);
}

const styles = StyleSheet.create({
	wrap: { gap: space.md },
	plot: {
		flexDirection: "row",
		alignItems: "flex-end",
		height: HEIGHT + 18 + 16,
	},
	col: { flex: 1, alignItems: "center", gap: 4 },
	barArea: { alignItems: "center", justifyContent: "flex-end", width: "100%" },
	// Wider than a thin bar, centred over it: "18k" over one of 31 bars.
	amount: {
		marginBottom: 3,
		width: 44,
		textAlign: "center",
		fontVariant: ["tabular-nums"],
	},
	bar: { width: "100%", maxWidth: 30, borderRadius: radius.sm / 2 },
	plain: { backgroundColor: colors.text },
	heavy: { backgroundColor: colors.violet },
	empty: { backgroundColor: colors.line },
	future: {
		backgroundColor: "transparent",
		borderWidth: 1,
		borderColor: colors.line,
		borderStyle: "dashed",
	},
	day: {
		height: 14,
		width: 28,
		textAlign: "center",
		fontVariant: ["tabular-nums"],
	},
	usual: {
		position: "absolute",
		left: 0,
		right: 0,
		borderTopWidth: 1,
		borderColor: colors.textFaint,
		borderStyle: "dashed",
	},
	pressed: { opacity: 0.6 },
	legend: { flexDirection: "row", flexWrap: "wrap", gap: space.lg },
	key: { flexDirection: "row", alignItems: "center", gap: space.xs },
	swatch: { width: 10, height: 10, borderRadius: 3 },
	dash: {
		width: 14,
		borderTopWidth: 1,
		borderColor: colors.textFaint,
		borderStyle: "dashed",
	},
});
