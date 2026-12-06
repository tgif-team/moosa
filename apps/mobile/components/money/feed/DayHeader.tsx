import type { FeedDay } from "@moosa/shared";
import { StyleSheet, View } from "react-native";
import { Text } from "@/components/ui";
import { formatSigned } from "@/lib/balance";
import { dayTitle } from "@/lib/period-dates";
import { colors, space } from "@/lib/theme";

// A day in the thread (#267): its name and what it did to the account on the
// left, the balance it ended on, faint, on the right (#270, D3).
export function DayHeader({ day, today }: { day: FeedDay; today: string }) {
	const net = Number(day.net.amount);
	return (
		<View style={styles.row} accessibilityRole="header">
			<Text variant="amount" style={styles.name}>
				{dayTitle(day.date, today)}
				{net !== 0 ? (
					<Text variant="amount" style={styles.net}>
						{`  ${formatSigned(day.net, { plus: true })}`}
					</Text>
				) : null}
			</Text>
			{day.balance ? (
				<Text
					variant="label"
					tone="faint"
					accessibilityLabel={`Balance at the end of the day ${formatSigned(day.balance)}`}
				>
					{formatSigned(day.balance)}
				</Text>
			) : null}
		</View>
	);
}

const styles = StyleSheet.create({
	row: {
		flexDirection: "row",
		alignItems: "baseline",
		justifyContent: "space-between",
		paddingHorizontal: space.screen + 4,
		paddingTop: space.xl,
		paddingBottom: space.sm,
	},
	name: { fontWeight: "600" },
	net: { fontWeight: "500", color: colors.textMuted },
});
