import { View } from "react-native";
import { Button, Card, Text } from "@/components/ui";
import type { CardState } from "@/lib/inbox";
import { space } from "@/lib/theme";

export function ActionCard({
	title,
	detail,
	confirm,
	state,
	busy,
	onConfirm,
}: {
	title: string;
	detail: string | null;
	confirm: string;
	state: CardState;
	busy: boolean;
	onConfirm: () => void;
}) {
	return (
		<Card variant="highlight">
			<View style={{ gap: space.sm }}>
				<Text variant="body">{title}</Text>
				{detail ? <Text variant="caption">{detail}</Text> : null}
				{state === "done" ? (
					<Text variant="label">Done</Text>
				) : state === "closed" ? null : (
					<Button
						label={confirm}
						onPress={onConfirm}
						loading={busy}
						disabled={busy}
					/>
				)}
			</View>
		</Card>
	);
}
