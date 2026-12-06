import { useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Card, Icon, Section, Text } from "@/components/ui";
import { IN_GREEN } from "@/lib/categories";
import { formatMoney } from "@/lib/display";
import { useHistory } from "@/lib/sort";
import {
	answerLabel,
	HISTORY_SHOWN,
	historyLines,
	monthBars,
	sortCopy,
} from "@/lib/sort-core";
import { colors, radius, space } from "@/lib/theme";

const DAY = new Intl.DateTimeFormat("en-GB", {
	day: "numeric",
	month: "short",
	year: "numeric",
});

/**
 * Everything with this shop or person, all time (#317): what it adds up to,
 * what a payment usually is, the last twelve months as bars, and every
 * payment (both ways for a person). A row opens that payment.
 */
export function HistoryCard({
	counterparty,
	current,
}: {
	counterparty: string | null;
	/** The payment on screen, marked in the list. */
	current: string;
}) {
	const router = useRouter();
	const h = useHistory(counterparty).data;
	const [all, setAll] = useState(false);
	if (!h || h.rows.length < 1) return null;
	const rows = all ? h.rows : h.rows.slice(0, HISTORY_SHOWN);
	const bars = monthBars(h);
	const both = h.in !== null && h.out !== null;
	return (
		<Section title={sortCopy.historyTitle(h.person)}>
			<Card style={styles.card}>
				<View style={styles.lines}>
					{historyLines(h).map((line) => (
						<Text key={line} variant="body">
							{line}
						</Text>
					))}
					{h.first ? (
						<Text variant="label">{`Since ${DAY.format(new Date(h.first))}`}</Text>
					) : null}
				</View>
				<View
					style={styles.bars}
					accessible
					accessibilityLabel="The last twelve months"
				>
					{bars.map((b) => (
						<View key={b.month} style={styles.cell}>
							<View style={styles.track}>
								<View
									style={[
										styles.bar,
										{
											height: `${Math.max(b.out > 0 ? 6 : 0, b.out * 100)}%`,
											backgroundColor: colors.violet,
										},
									]}
								/>
								{both ? (
									<View
										style={[
											styles.bar,
											{
												height: `${Math.max(b.in > 0 ? 6 : 0, b.in * 100)}%`,
												backgroundColor: IN_GREEN,
											},
										]}
									/>
								) : null}
							</View>
							<Text variant="tag" tone="faint">
								{b.label}
							</Text>
						</View>
					))}
				</View>
				<View>
					{rows.map((r, i) => {
						const here = r.id === current;
						const isIn = r.direction === "in";
						return (
							<Pressable
								key={r.id}
								disabled={here}
								accessibilityRole="button"
								onPress={() => router.push(`/transaction/${r.id}`)}
								style={({ pressed }) => [
									styles.row,
									i > 0 && styles.rowLine,
									here && styles.here,
									pressed && styles.pressed,
								]}
							>
								<View style={styles.flex}>
									<Text variant="amount">
										{DAY.format(new Date(r.occurredAt))}
									</Text>
									<Text variant="label" numberOfLines={1}>
										{[
											here ? "This one" : null,
											isIn ? "They sent you" : answerLabel(r.category ?? null),
											r.group ? `Part of ${r.group.name}` : null,
										]
											.filter(Boolean)
											.join(" · ")}
									</Text>
								</View>
								<Text
									variant="amount"
									style={[styles.tabular, isIn && { color: IN_GREEN }]}
								>
									{`${isIn ? "+" : "−"}${formatMoney(r.money)}`}
								</Text>
								{here ? null : (
									<Icon
										name="chevron.right"
										size={12}
										color={colors.textFaint}
									/>
								)}
							</Pressable>
						);
					})}
				</View>
				{!all && h.rows.length > HISTORY_SHOWN ? (
					<Pressable
						accessibilityRole="button"
						onPress={() => setAll(true)}
						style={styles.more}
					>
						<Text variant="amount" style={styles.link}>
							{sortCopy.showAll(h.rows.length)}
						</Text>
					</Pressable>
				) : null}
			</Card>
		</Section>
	);
}

const styles = StyleSheet.create({
	card: { gap: space.lg },
	lines: { gap: 2 },
	bars: { flexDirection: "row", gap: 4, height: 72, alignItems: "flex-end" },
	cell: { flex: 1, alignItems: "center", gap: 4 },
	track: {
		height: 52,
		width: "100%",
		flexDirection: "row",
		alignItems: "flex-end",
		justifyContent: "center",
		gap: 1,
		borderRadius: 4,
		backgroundColor: colors.bg,
		overflow: "hidden",
	},
	bar: { flex: 1, borderRadius: 3 },
	row: {
		flexDirection: "row",
		alignItems: "center",
		gap: space.md,
		minHeight: 52,
		paddingVertical: space.sm,
	},
	rowLine: {
		borderTopWidth: StyleSheet.hairlineWidth,
		borderTopColor: colors.line,
	},
	here: {
		backgroundColor: colors.bg,
		marginHorizontal: -space.sm,
		paddingHorizontal: space.sm,
		borderRadius: radius.sm,
	},
	flex: { flex: 1, gap: 2 },
	tabular: { fontVariant: ["tabular-nums"] },
	pressed: { opacity: 0.6 },
	more: { minHeight: 44, justifyContent: "center", alignItems: "center" },
	link: { color: colors.violet },
});
