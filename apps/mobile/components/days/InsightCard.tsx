import type { DayInsight } from "@moosa/shared";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { Button, Card, Tag, Text } from "@/components/ui";
import { useAddPlanSpend } from "@/lib/days-data";
import { settled } from "@/lib/haptics";
import { openMoosa } from "@/lib/moosa-context";
import { space } from "@/lib/theme";

/**
 * One thing your days do to your money (#268): the number that matters,
 * what it means, the goal it touches and the one thing to do about it.
 * The facts are Moosa's rules; the words are the model's.
 */
export function InsightCard({
	insight,
	onOpenDay,
}: {
	insight: DayInsight;
	/** Show a day's plan on this screen. */
	onOpenDay: (date: string) => void;
}) {
	const a = insight.action;
	const add = useAddPlanSpend(a.type === "plan" ? a.date : "");
	const [done, setDone] = useState(false);

	function act() {
		if (a.type === "open_day") return onOpenDay(a.date);
		if (a.type === "ask")
			return openMoosa({ screen: "days", label: "Your days" }, a.question);
		add.mutate(
			{ title: a.title, expected: Math.round(Number(a.amount.amount)) },
			{
				onSuccess: () => {
					settled();
					setDone(true);
					onOpenDay(a.date);
				},
			},
		);
	}

	return (
		<Card style={styles.card}>
			<View style={styles.figureRow}>
				<Text variant="figure">{insight.figure}</Text>
				{insight.unit ? (
					<Text variant="label" tone="muted" style={styles.unit}>
						{insight.unit}
					</Text>
				) : null}
			</View>
			<View style={styles.words}>
				<Text variant="title">{insight.title}</Text>
				<Text variant="body" tone="muted">
					{insight.detail}
				</Text>
			</View>
			{insight.goal ? (
				<View style={styles.tags}>
					<Tag label={insight.goal.words} variant="soft" />
				</View>
			) : null}
			{add.isError ? (
				<Text variant="label" tone="danger">
					That didn't save. Check your connection and try again.
				</Text>
			) : null}
			<Button
				label={done ? "Added to the plan" : a.label}
				variant={a.type === "plan" ? "primary" : "secondary"}
				disabled={done}
				loading={add.isPending}
				onPress={act}
			/>
		</Card>
	);
}

const styles = StyleSheet.create({
	card: { gap: space.md },
	figureRow: { flexDirection: "row", alignItems: "baseline", gap: space.sm },
	unit: { flexShrink: 1 },
	words: { gap: space.xs },
	tags: { flexDirection: "row", flexWrap: "wrap" },
});
