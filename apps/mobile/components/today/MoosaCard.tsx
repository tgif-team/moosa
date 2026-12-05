import { useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Card, Text } from "@/components/ui";
import { relativeTime, useInboxId, useMoosaInbox } from "@/lib/moosa";
import { space } from "@/lib/theme";

function Inbox({ inbox }: { inbox: string }) {
	const router = useRouter();
	const message = useMoosaInbox(inbox);
	const [dismissed, setDismissed] = useState<string | null>(null);
	if (!message || message.id === dismissed) return null;
	const noticed = message.kind === "noticed";
	return (
		<View>
			<Pressable
				accessibilityRole="button"
				accessibilityLabel={
					noticed ? "Open what Moosa knows about you" : "Open Ask Moosa"
				}
				onPress={() => router.push(noticed ? "/knows" : "/moosa")}
				style={({ pressed }) => [pressed && styles.pressed]}
			>
				<Card variant="highlight" style={styles.card}>
					<Text variant="label">
						● Moosa · {relativeTime(message.createdAt)}
					</Text>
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
			</Pressable>
			<Pressable
				accessibilityRole="button"
				accessibilityLabel="Dismiss"
				hitSlop={12}
				style={({ pressed }) => [styles.dismiss, pressed && styles.pressed]}
				onPress={() => setDismissed(message.id)}
			>
				<Text variant="label">✕</Text>
			</Pressable>
		</View>
	);
}

export function MoosaCard() {
	const inbox = useInboxId().data;
	return inbox ? <Inbox inbox={inbox} /> : null;
}

const styles = StyleSheet.create({
	card: { gap: space.sm },
	dismiss: { position: "absolute", top: space.lg, right: space.lg },
	pressed: { opacity: 0.7 },
});
