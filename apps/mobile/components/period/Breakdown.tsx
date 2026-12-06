import type { PeriodSummary } from "@moosa/shared";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Text } from "@/components/ui";
import { splitMoney } from "@/lib/display";
import { alpha, colors, radius, space } from "@/lib/theme";

type Category = PeriodSummary["categories"][number];

const SHOWN = 6;

const STATUS: Record<NonNullable<Category["status"]>, string> = {
	above: "Above usual",
	within: "Usual",
	below: "Below usual",
	new: "New this time",
};

/**
 * Where the money went: one row per category with its share, and a bar whose
 * lilac band is the user's usual range for it. The fill past the band is
 * what changed.
 */
export function Breakdown({
	categories,
	learning,
}: {
	categories: Category[];
	learning: boolean;
}) {
	const [all, setAll] = useState(false);
	const shown = all ? categories : categories.slice(0, SHOWN);
	const scale = Math.max(
		1,
		...categories.map((c) =>
			Math.max(Number(c.spent.amount), Number(c.usual?.high.amount ?? 0)),
		),
	);
	const pct = (n: number) => `${Math.min(100, (n / scale) * 100)}%` as const;
	return (
		<View style={styles.list}>
			{shown.map((c) => {
				const spent = Number(c.spent.amount);
				const money = splitMoney(c.spent);
				const low = Number(c.usual?.low.amount ?? 0);
				const high = Number(c.usual?.high.amount ?? 0);
				const over = c.status === "above";
				return (
					<View
						key={c.category}
						style={styles.row}
						accessible
						accessibilityLabel={`${c.label}: ${money.value} ${money.unit}, ${Math.round(c.share * 100)} percent${c.status ? `, ${STATUS[c.status].toLowerCase()}` : ""}`}
					>
						<View style={styles.head}>
							<Text variant="amount" numberOfLines={1} style={styles.name}>
								{c.label}
							</Text>
							<Text variant="amount" style={styles.figure}>
								{money.value}
								<Text tone="faint">{` ${money.unit}`}</Text>
							</Text>
						</View>
						<View style={styles.track}>
							<View
								style={[
									styles.fill,
									{ width: pct(spent) },
									over ? styles.fillOver : null,
								]}
							/>
							{c.usual && high > 0 ? (
								<View
									style={[
										styles.band,
										{
											left: pct(low),
											width: pct(Math.max(high - low, scale * 0.015)),
										},
									]}
								/>
							) : null}
						</View>
						<Text variant="label" tone="muted">
							{`${Math.round(c.share * 100)} % · ${c.count} ${c.count === 1 ? "purchase" : "purchases"}`}
							{c.status && c.status !== "within" ? (
								<Text
									variant="label"
									tone={over ? "default" : "muted"}
								>{` · ${STATUS[c.status]}`}</Text>
							) : null}
						</Text>
					</View>
				);
			})}
			<View style={styles.foot}>
				{learning ? (
					<Text variant="label" tone="muted" style={styles.flex}>
						Still learning your usual for each category.
					</Text>
				) : (
					<View style={styles.key}>
						<View style={styles.keyBand} />
						<Text variant="label" tone="muted">
							Your usual range
						</Text>
					</View>
				)}
				{categories.length > SHOWN ? (
					<Pressable
						onPress={() => setAll((v) => !v)}
						hitSlop={12}
						accessibilityRole="button"
					>
						<Text variant="label" tone="default">
							{all ? "Show fewer" : `All ${categories.length}`}
						</Text>
					</Pressable>
				) : null}
			</View>
		</View>
	);
}

const BAR = 10;

const styles = StyleSheet.create({
	list: { gap: space.lg },
	row: { gap: 6 },
	head: { flexDirection: "row", alignItems: "baseline", gap: space.sm },
	name: { flex: 1 },
	figure: { fontVariant: ["tabular-nums"] },
	track: {
		height: BAR,
		borderRadius: radius.pill,
		backgroundColor: colors.bg,
		overflow: "hidden",
	},
	band: {
		position: "absolute",
		top: 0,
		bottom: 0,
		backgroundColor: alpha(colors.lilac, 0.45),
		borderLeftWidth: 2,
		borderRightWidth: 2,
		borderColor: colors.violet,
	},
	fill: {
		height: BAR,
		borderRadius: radius.pill,
		backgroundColor: alpha(colors.text, 0.82),
	},
	fillOver: { backgroundColor: colors.violetDeep },
	foot: {
		flexDirection: "row",
		alignItems: "center",
		justifyContent: "space-between",
		gap: space.md,
	},
	flex: { flex: 1 },
	key: { flexDirection: "row", alignItems: "center", gap: space.xs },
	keyBand: {
		width: 16,
		height: BAR,
		borderRadius: 2,
		backgroundColor: alpha(colors.lilac, 0.45),
		borderLeftWidth: 2,
		borderRightWidth: 2,
		borderColor: colors.violet,
	},
});
