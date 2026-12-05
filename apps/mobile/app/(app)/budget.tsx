import { incomeLabel } from "@moosa/shared";
import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { Sheet, SheetNote, SheetSave } from "@/components/connections/Sheet";
import { paydayWords } from "@/components/money/BudgetCard";
import { Field } from "@/components/onboarding/Field";
import { Button, Loading, Text } from "@/components/ui";
import { errorText, LATER } from "@/lib/connections-data";
import { formatMoney } from "@/lib/display";
import { useBudget, useSetBudget } from "@/lib/money";
import { space } from "@/lib/theme";

const EVERY = {
	monthly: "a month",
	biweekly: "every two weeks",
	weekly: "a week",
};

const whole = (text: string) => {
	const digits = text.replace(/[^\d]/g, "");
	return digits ? Number(digits) : null;
};

// Your monthly budget (#199): Moosa's figure from regular income minus rent
// and bills, or your own. Shown on Today; the score doesn't use it.
export default function BudgetScreen() {
	const query = useBudget();
	const save = useSetBudget();
	const budget = query.data;
	const [draft, setDraft] = useState("");
	const [done, setDone] = useState(false);
	const current = budget?.monthly
		? String(Math.round(Number(budget.monthly.amount)))
		: "";
	useEffect(() => setDraft(current), [current]);
	const amount = whole(draft);
	const changed = amount !== null && String(amount) !== current;
	const yours = budget?.source === "yours";

	const regular = (budget?.streams ?? []).filter((s) => s.kind);
	return (
		<Sheet
			icon="banknote"
			title="Your monthly budget"
			status={
				budget?.monthly
					? `${formatMoney(budget.monthly)} · ${yours ? "your figure" : "from your income"}`
					: "Not set yet"
			}
			on={Boolean(budget?.monthly)}
			about="What you can spend on everyday things in a month. Moosa works it out from your regular income minus rent and bills, unless you set your own. Your score doesn't use it."
			footer={
				<SheetSave
					changed={changed}
					saving={save.isPending}
					saved={done}
					error={save.isError ? errorText(save.error, LATER) : null}
					onPress={() => {
						setDone(false);
						save.mutate(amount, { onSuccess: () => setDone(true) });
					}}
				/>
			}
		>
			{!budget ? (
				query.isError ? (
					<SheetNote text={LATER} error />
				) : (
					<Loading delay={400} />
				)
			) : (
				<View style={styles.body}>
					<Field
						label={`Your budget a month${budget.monthly ? ` (${budget.monthly.currency})` : ""}`}
						value={draft}
						onChangeText={(t) => {
							setDone(false);
							setDraft(t.replace(/[^\d]/g, ""));
						}}
						keyboardType="number-pad"
						returnKeyType="done"
						placeholder="e.g. 120000"
					/>
					{regular.length ? (
						<View style={styles.list}>
							<Text variant="label">Regular money in</Text>
							{regular.map((s) => (
								<Text key={s.key} variant="body">
									{`${s.name ?? "Someone"}: about ${formatMoney(s.typical)} ${EVERY[s.rhythm]}, ${incomeLabel(s.kind ?? "").toLowerCase()}${s.assumed ? " (Moosa's guess)" : ""}`}
								</Text>
							))}
							{budget.fixed ? (
								<Text variant="body" tone="muted">
									{`Rent and bills: about ${formatMoney(budget.fixed)} a month`}
								</Text>
							) : null}
							{paydayWords(budget.payday) ? (
								<Text variant="body" tone="muted">
									{`Next ${paydayWords(budget.payday)}`}
								</Text>
							) : null}
						</View>
					) : (
						<Text variant="body" tone="muted">
							Moosa hasn't seen a regular income yet. Connect your bank or add a
							statement, or set your own figure.
						</Text>
					)}
					{yours && budget.income ? (
						<Button
							label="Use Moosa's figure instead"
							variant="secondary"
							loading={save.isPending}
							onPress={() => {
								setDone(false);
								save.mutate(null, { onSuccess: () => setDone(true) });
							}}
						/>
					) : null}
				</View>
			)}
		</Sheet>
	);
}

const styles = StyleSheet.create({
	body: { gap: space.xl },
	list: { gap: space.sm },
});
