import type { CounterpartyAsk } from "@moosa/shared";
import { useEffect } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Card, Section, Text } from "@/components/ui";
import { formatMoney } from "@/lib/display";
import { moneyCopy, useAsks, useSnooze } from "@/lib/money";
import { space } from "@/lib/theme";
import { PersonPicker } from "./PersonPicker";

function Ask({ ask }: { ask: CounterpartyAsk }) {
	const snooze = useSnooze();
	const out = ask.direction === "out";
	return (
		<Card style={styles.card}>
			<View style={styles.head}>
				<View style={styles.who}>
					<Text variant="title" numberOfLines={1}>
						{ask.name}
					</Text>
					<Text variant="label" tone="muted">
						{`${out ? moneyCopy.outCount(ask.count) : moneyCopy.inCount(ask.count)} · ${formatMoney(ask.total)}`}
					</Text>
				</View>
				<Pressable
					accessibilityRole="button"
					accessibilityLabel={`${moneyCopy.notNow}: ${ask.name}`}
					hitSlop={12}
					disabled={snooze.isPending}
					onPress={() =>
						snooze.mutate({ key: ask.key, direction: ask.direction })
					}
					style={({ pressed }) => pressed && styles.pressed}
				>
					<Text variant="label" tone="muted">
						{moneyCopy.notNow}
					</Text>
				</Pressable>
			</View>
			{out ? (
				<Text variant="body" tone="muted">
					{moneyCopy.countedForNow}
				</Text>
			) : null}
			<PersonPicker
				personKey={ask.key}
				direction={ask.direction}
				saved={null}
			/>
		</Card>
	);
}

/** Today's "Who's this?" (#199): at most three people Moosa doesn't know. */
export function WhoIsThis({
	one = false,
	onIdle,
}: {
	one?: boolean;
	/** #237: nothing left to ask, so Today can show the next task. */
	onIdle?: () => void;
} = {}) {
	const asks = useAsks().data ?? [];
	useEffect(() => {
		if (asks.length === 0) onIdle?.();
	}, [asks.length, onIdle]);
	if (asks.length === 0) return null;
	// #237: Today's task slot shows one person at a time; answered or put
	// off, the next one comes.
	if (one) {
		const [first] = asks;
		return <Ask key={`${first.direction}|${first.key}`} ask={first} />;
	}
	return (
		<Section title={moneyCopy.askTitle}>
			<Text variant="body" tone="muted" style={styles.intro}>
				{moneyCopy.askBody}
			</Text>
			{asks.map((ask) => (
				<Ask key={`${ask.direction}|${ask.key}`} ask={ask} />
			))}
		</Section>
	);
}

const styles = StyleSheet.create({
	intro: { marginBottom: space.sm },
	card: { gap: space.md, marginBottom: space.md },
	head: {
		flexDirection: "row",
		alignItems: "flex-start",
		justifyContent: "space-between",
		gap: space.md,
	},
	who: { flex: 1, gap: space.xs },
	pressed: { opacity: 0.6 },
});
