import type { TodayResponse } from "@moosa/shared";
import { StyleSheet, View } from "react-native";
import { BigNumber, Card, Text } from "@/components/ui";
import { splitMoney } from "@/lib/display";
import { contextCopy, settleLine } from "@/lib/purchase-context-copy";
import type { ReviewDay } from "@/lib/review";
import { space } from "@/lib/theme";
import { ContextPicker } from "./ContextPicker";

/**
 * "Before your score settles" (#65): the purchases that pulled the day down
 * most, each with the quick answers. An answer moves the score in place and
 * the row leaves the card; nothing here when there is nothing to ask.
 */
export function SettleCard({
	review,
	day,
}: {
	review: TodayResponse;
	day: ReviewDay;
}) {
	if (review.askAbout.length === 0) return null;
	return (
		<Card style={styles.card}>
			<View style={styles.head}>
				<Text variant="title" accessibilityRole="header">
					{contextCopy.cardTitle}
				</Text>
				<Text variant="body" tone="muted">
					{settleLine(day === "Today" ? "today" : "yesterday")}
				</Text>
			</View>
			{review.askAbout.map((a) => {
				const { value, unit } = splitMoney(a.amount);
				return (
					<View key={a.transactionId} style={styles.row}>
						<View style={styles.what}>
							<Text variant="amount" numberOfLines={1} style={styles.merchant}>
								{a.merchant}
							</Text>
							<BigNumber value={value} unit={unit} size="stat" />
						</View>
						<ContextPicker
							transactionId={a.transactionId}
							saved={null}
							source="card"
						/>
					</View>
				);
			})}
		</Card>
	);
}

const styles = StyleSheet.create({
	card: { gap: space.xl },
	head: { gap: space.xs },
	row: { gap: space.md },
	what: {
		flexDirection: "row",
		justifyContent: "space-between",
		alignItems: "center",
		gap: space.md,
	},
	merchant: { flexShrink: 1 },
});
