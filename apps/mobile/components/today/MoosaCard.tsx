import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Card, Text } from "@/components/ui";
import { relativeTime, useInboxId, useMoosaInbox } from "@/lib/moosa";
import { space } from "@/lib/theme";

function Inbox({ inbox }: { inbox: string }) {
	const message = useMoosaInbox(inbox);
	const [dismissed, setDismissed] = useState<string | null>(null);
	if (!message || message.id === dismissed) return null;
	return (
		<Card variant="highlight" style={styles.card}>
			<View style={styles.head}>
				<Text variant="label">● Moosa · {relativeTime(message.createdAt)}</Text>
				<Pressable
					accessibilityRole="button"
					accessibilityLabel="Dismiss"
					hitSlop={12}
					onPress={() => setDismissed(message.id)}
				>
					<Text variant="label">✕</Text>
				</Pressable>
			</View>
			<Text variant="body">{message.body}</Text>
			{message.goalWords ? (
				<Text variant="caption">“{message.goalWords}”</Text>
			) : null}
			{message.evidence ? (
				<Text variant="caption">{message.evidence}</Text>
			) : null}
			{message.option ? (
				<Text variant="body">{message.option.line}</Text>
			) : null}
		</Card>
	);
}

export function MoosaCard() {
	const inbox = useInboxId().data;
	return inbox ? <Inbox inbox={inbox} /> : null;
}

const styles = StyleSheet.create({
	card: { gap: space.sm },
	head: { flexDirection: "row", justifyContent: "space-between" },
});
