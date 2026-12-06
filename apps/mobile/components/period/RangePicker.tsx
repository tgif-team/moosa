import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Button, Card, Text } from "@/components/ui";
import {
	customPeriod,
	earliest,
	monthGrid,
	monthName,
	nextMonth,
	type Period,
	rangeShort,
} from "@/lib/period-dates";
import { colors, radius, space } from "@/lib/theme";

const LETTERS = ["M", "T", "W", "T", "F", "S", "S"];

/** Two taps on a month: the first day, then the last. */
export function RangePicker({
	initial,
	today,
	onPick,
	onCancel,
}: {
	initial: Period;
	today: string;
	onPick: (p: Period) => void;
	onCancel: () => void;
}) {
	const [month, setMonth] = useState(`${initial.to.slice(0, 8)}01`);
	const [start, setStart] = useState<string | null>(initial.from);
	const [end, setEnd] = useState<string | null>(initial.to);
	const first = earliest(today);
	const tap = (d: string) => {
		if (start === null || end !== null) {
			setStart(d);
			setEnd(null);
		} else if (d < start) {
			setEnd(start);
			setStart(d);
		} else setEnd(d);
	};
	const canBack = nextMonth(month, -1) >= `${first.slice(0, 8)}01`;
	const canForward = nextMonth(month, 1) <= today;
	const ready = start !== null;
	const picked = start ? customPeriod(start, end ?? start, today) : null;
	return (
		<Card style={styles.card}>
			<View style={styles.head}>
				<Pressable
					onPress={() => setMonth(nextMonth(month, -1))}
					disabled={!canBack}
					hitSlop={12}
					accessibilityRole="button"
					accessibilityLabel="Previous month"
				>
					<Text variant="title" tone={canBack ? "default" : "faint"}>
						‹
					</Text>
				</Pressable>
				<Text variant="amount">{monthName(month, today)}</Text>
				<Pressable
					onPress={() => setMonth(nextMonth(month, 1))}
					disabled={!canForward}
					hitSlop={12}
					accessibilityRole="button"
					accessibilityLabel="Next month"
				>
					<Text variant="title" tone={canForward ? "default" : "faint"}>
						›
					</Text>
				</Pressable>
			</View>
			<View style={styles.grid}>
				{LETTERS.map((l, i) => (
					<Text
						// biome-ignore lint/suspicious/noArrayIndexKey: fixed weekday header
						key={i}
						variant="tag"
						tone="faint"
						style={styles.cell}
					>
						{l}
					</Text>
				))}
				{monthGrid(month).map((d, i) => {
					if (!d)
						// biome-ignore lint/suspicious/noArrayIndexKey: empty grid cells
						return <View key={`x${i}`} style={styles.cell} />;
					const off = d > today || d < first;
					const lo = start;
					const hi = end ?? start;
					const edge = d === lo || d === hi;
					const inside = lo && hi && d > lo && d < hi;
					return (
						<Pressable
							key={d}
							disabled={off}
							onPress={() => tap(d)}
							accessibilityRole="button"
							accessibilityState={{ selected: edge || Boolean(inside) }}
							accessibilityLabel={d}
							style={[styles.cell, inside && styles.inside]}
						>
							<View style={[styles.dot, edge && styles.edge]}>
								<Text
									variant="amount"
									tone={off ? "faint" : undefined}
									style={edge ? styles.edgeText : undefined}
								>
									{Number(d.slice(8))}
								</Text>
							</View>
						</Pressable>
					);
				})}
			</View>
			<Text variant="label" tone="muted">
				{picked
					? end
						? rangeShort(picked.from, picked.to, today)
						: "Now tap the last day"
					: "Tap the first day"}
			</Text>
			<View style={styles.actions}>
				<Button label="Cancel" variant="ghost" onPress={onCancel} />
				<Button
					label="Show"
					disabled={!ready}
					onPress={() => picked && onPick(picked)}
				/>
			</View>
		</Card>
	);
}

const CELL = `${100 / 7}%` as const;

const styles = StyleSheet.create({
	card: { gap: space.md },
	head: {
		flexDirection: "row",
		alignItems: "center",
		justifyContent: "space-between",
		paddingHorizontal: space.sm,
	},
	grid: { flexDirection: "row", flexWrap: "wrap" },
	cell: {
		width: CELL,
		height: 40,
		alignItems: "center",
		justifyContent: "center",
		textAlign: "center",
	},
	inside: { backgroundColor: colors.bg },
	dot: {
		width: 36,
		height: 36,
		borderRadius: radius.pill,
		alignItems: "center",
		justifyContent: "center",
	},
	edge: { backgroundColor: colors.text },
	edgeText: { color: colors.onDark },
	actions: { flexDirection: "row", justifyContent: "flex-end", gap: space.sm },
});
