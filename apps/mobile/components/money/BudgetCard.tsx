import { useRouter } from "expo-router";
import { Pressable, StyleSheet, View } from "react-native";
import { Card, Text } from "@/components/ui";
import { formatMoney } from "@/lib/display";
import { useBudget } from "@/lib/money";
import { space } from "@/lib/theme";

const DAY_MS = 86_400_000;

export function paydayWords(
	iso: string | null,
	now = Date.now(),
): string | null {
	if (!iso) return null;
	const days = Math.ceil((Date.parse(iso) - now) / DAY_MS);
	if (days < 0) return null;
	if (days === 0) return "payday today";
	if (days === 1) return "payday tomorrow";
	return `payday in ${days} days`;
}

/**
 * This month at a glance (#199): the budget, what's left of it and the next
 * payday. Opens the budget screen. Hidden until Moosa has a budget.
 */
export function BudgetCard() {
	const router = useRouter();
	const budget = useBudget().data;
	if (!budget?.monthly) return null;
	const { monthly, spent } = budget;
	const leftCents =
		Math.round(Number(monthly.amount) * 100) -
		(spent && spent.currency === monthly.currency
			? Math.round(Number(spent.amount) * 100)
			: 0);
	const over = leftCents < 0;
	const left = {
		amount: (Math.abs(leftCents) / 100).toFixed(2),
		currency: monthly.currency,
	};
	const facts = [
		spent ? `${formatMoney(spent)} spent on everyday things` : null,
		paydayWords(budget.payday),
	].filter(Boolean);
	return (
		<Pressable
			accessibilityRole="button"
			accessibilityLabel="Open your monthly budget"
			onPress={() => router.push("/budget")}
			style={({ pressed }) => pressed && styles.pressed}
		>
			<Card style={styles.card}>
				<Text variant="label">This month</Text>
				<View style={styles.line}>
					<Text variant="title">
						{over
							? `${formatMoney(left)} over your ${formatMoney(monthly)}`
							: `${formatMoney(left)} left of ${formatMoney(monthly)}`}
					</Text>
				</View>
				{facts.length ? (
					<Text variant="body" tone="muted">
						{facts.join(" · ")}
					</Text>
				) : null}
				<Text variant="label" tone="muted">
					{budget.source === "yours"
						? "Your own figure. Tap to change."
						: "From your regular income, minus rent and bills. Tap to change."}
				</Text>
			</Card>
		</Pressable>
	);
}

const styles = StyleSheet.create({
	card: { gap: space.xs },
	line: { flexDirection: "row", alignItems: "baseline" },
	pressed: { opacity: 0.7 },
});
