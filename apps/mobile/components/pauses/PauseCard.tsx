import { StyleSheet, View } from "react-native";
import { Card, Tag, Text } from "@/components/ui";
import {
	type AnsweredPause,
	decisionLabel,
	pauseItems,
	pauseMeta,
} from "@/lib/pause-history";
import { base, space } from "@/lib/theme";

// One saved pause: where it was, what you were buying, what MoosPause asked,
// what you wrote and what you did. Leaving and going ahead get the same plain tag: neither is
// the right answer.
export function PauseCard({ pause, now }: { pause: AnsweredPause; now: Date }) {
	const { reason, decision } = pause.reflection;
	const items = pauseItems(pause);
	return (
		<Card style={styles.card}>
			<View style={base.row}>
				<View style={styles.head}>
					<Text variant="amount" numberOfLines={1}>
						{pause.site}
					</Text>
					<Text variant="label">{pauseMeta(pause, now)}</Text>
				</View>
				<Tag variant="soft" label={decisionLabel(decision)} />
			</View>
			{items.lines.length > 0 ? (
				<View style={styles.pair}>
					<Text variant="caption" tone="muted">
						You were buying
					</Text>
					{items.lines.map((item) => (
						<View key={item.key} style={styles.item}>
							<Text variant="body" numberOfLines={2} style={styles.itemName}>
								{item.name}
							</Text>
							{item.price ? <Text variant="amount">{item.price}</Text> : null}
						</View>
					))}
					{items.more > 0 ? (
						<Text variant="body" tone="muted">
							and {items.more} more
						</Text>
					) : null}
				</View>
			) : null}
			<View style={styles.pair}>
				<Text variant="caption" tone="muted">
					MoosPause asked
				</Text>
				<Text variant="body">{pause.question}</Text>
			</View>
			{reason ? (
				<View style={styles.pair}>
					<Text variant="caption" tone="muted">
						You wrote
					</Text>
					<Text variant="title">{reason}</Text>
				</View>
			) : (
				<Text variant="body" tone="muted">
					No reason written this time.
				</Text>
			)}
		</Card>
	);
}

const styles = StyleSheet.create({
	card: { gap: space.lg },
	head: { flex: 1, gap: 2, marginRight: space.md },
	pair: { gap: space.xs },
	item: {
		flexDirection: "row",
		alignItems: "baseline",
		justifyContent: "space-between",
		gap: space.md,
	},
	itemName: { flex: 1 },
});
