import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { Sheet, SheetNote, SheetSave } from "@/components/connections/Sheet";
import { sourceLine } from "@/components/money/MoneyHero";
import { Field } from "@/components/onboarding/Field";
import { Button, Loading, Text } from "@/components/ui";
import {
	formatSigned,
	parseAmount,
	useBalance,
	useClearBalance,
	useSafeToSpend,
	useSetBalance,
} from "@/lib/balance";
import { errorText, LATER } from "@/lib/connections-data";
import { space } from "@/lib/theme";

const DAY = new Intl.DateTimeFormat("en-GB", {
	weekday: "short",
	day: "numeric",
	month: "short",
	timeZone: "Europe/Budapest",
});

// Your balance (#270): what Moosa counts you have now, where that comes
// from, and a field to say the real number. From the bank it simply shows;
// typed, every payment after moves it. Also how safe-to-spend is worked out.
export default function BalanceSheet() {
	const query = useBalance();
	const safe = useSafeToSpend().data;
	const save = useSetBalance();
	const clear = useClearBalance();
	const b = query.data;
	const [draft, setDraft] = useState("");
	const [done, setDone] = useState(false);
	const current = b?.money ? String(Math.round(Number(b.money.amount))) : "";
	useEffect(() => setDraft(current), [current]);
	const amount = parseAmount(draft);
	const changed = amount !== null && String(Math.round(amount)) !== current;
	const bank = b?.source === "bank";

	return (
		<Sheet
			icon="creditcard"
			title="Your balance"
			status={
				b?.money
					? `${formatSigned(b.money)}, ${sourceLine(b).charAt(0).toLowerCase()}${sourceLine(b).slice(1)}`
					: "Not set yet"
			}
			on={Boolean(b?.money)}
			about={
				bank
					? "Read from your bank each time you open Moosa. Payments Moosa sees before the bank does move it straight away."
					: "Say it once. Every payment Moosa sees after that moves it, so it stays live. Cash you add by hand doesn't."
			}
			footer={
				bank ? null : (
					<SheetSave
						changed={changed}
						saving={save.isPending}
						saved={done}
						error={save.isError ? errorText(save.error, LATER) : null}
						onPress={() => {
							if (amount === null) return;
							setDone(false);
							save.mutate(amount, { onSuccess: () => setDone(true) });
						}}
					/>
				)
			}
		>
			{!b ? (
				query.isError ? (
					<SheetNote text={LATER} error />
				) : (
					<Loading delay={400} />
				)
			) : (
				<View style={styles.body}>
					{bank ? (
						<View style={styles.list}>
							{b.accounts.map((a) => (
								<View key={a.label} style={styles.line}>
									<Text variant="body" style={styles.flex}>
										{a.label}
									</Text>
									<Text variant="amount">
										{formatSigned(a.money)}
										{a.converted ? (
											<Text variant="label">{`  ${formatSigned(a.converted)}`}</Text>
										) : null}
									</Text>
								</View>
							))}
							{b.partial ? (
								<Text variant="body" tone="muted">
									One account is in a currency without today's rate, so it isn't
									in the total.
								</Text>
							) : null}
						</View>
					) : (
						<Field
							label="What's in your account now (Ft)"
							value={draft}
							onChangeText={(t) => {
								setDone(false);
								setDraft(t);
							}}
							keyboardType="numbers-and-punctuation"
							returnKeyType="done"
							placeholder="e.g. 22 488"
							autoFocus={!b.money}
						/>
					)}
					{safe?.perDay ? (
						<View style={styles.list}>
							<Text variant="label">
								{`Safe to spend: ${formatSigned(safe.perDay)} a day until ${safe.untilPayday ? `payday, ${DAY.format(new Date(safe.until))}` : "the month's end"}`}
							</Text>
							{safe.parts.map((p) => (
								<View key={p.label} style={styles.line}>
									<Text variant="body" style={styles.flex} numberOfLines={1}>
										{p.label}
									</Text>
									<Text variant="amount">{formatSigned(p.money)}</Text>
								</View>
							))}
							{safe.left ? (
								<View style={styles.line}>
									<Text variant="body" style={styles.flex}>
										{`Over ${safe.days} ${safe.days === 1 ? "day" : "days"}`}
									</Text>
									<Text variant="amount">{formatSigned(safe.left)}</Text>
								</View>
							) : null}
						</View>
					) : null}
					{!bank && b.money ? (
						<Button
							label="Remove my balance"
							variant="ghost"
							loading={clear.isPending}
							onPress={() => clear.mutate()}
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
	line: { flexDirection: "row", alignItems: "baseline", gap: space.sm },
	flex: { flex: 1 },
});
