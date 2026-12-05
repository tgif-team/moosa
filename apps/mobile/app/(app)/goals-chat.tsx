import { useLocalSearchParams } from "expo-router";
import { useEffect } from "react";
import { Alert, Pressable, StyleSheet, View } from "react-native";
import { ChatComposer } from "@/components/goals/ChatComposer";
import { GoalThread, useGoalChat } from "@/components/goals/GoalChat";
import { GlassSheet, Loading, Text } from "@/components/ui";
import { useGoals } from "@/lib/goals";
import { clearedLine } from "@/lib/inbox";
import { useClearGoalChat, useGoalRoomId } from "@/lib/moosa";
import { base, colors, space } from "@/lib/theme";

// The goal chat, as its own dark glass layer over the Goals tab: the
// conversation scrolls in the body, following the newest message, and the
// composer stays pinned above the keyboard.
export default function GoalsChat() {
	const room = useGoalRoomId().data;
	if (!room)
		return (
			<GlassSheet variant="full" title="Change your goals">
				<Loading delay={400} />
			</GlassSheet>
		);
	return <GoalsChatRoom room={room} />;
}

function GoalsChatRoom({ room }: { room: string }) {
	const { data } = useGoals();
	const chat = useGoalChat(data ?? [], room);
	const { text } = useLocalSearchParams<{ text?: string }>();
	const { setInput } = chat;
	useEffect(() => {
		if (text) setInput(text);
	}, [text, setInput]);
	const clear = useClearGoalChat();
	const empty = chat.items.length === 0;
	const caption = clear.isError
		? "Couldn't clear. Try again."
		: clear.isSuccess
			? clearedLine(clear.data)
			: null;
	function confirmClear() {
		Alert.alert(
			"Clear this conversation?",
			"Your messages and everything Moosa drafted here are removed for good. Your goals stay.",
			[
				{ text: "Cancel", style: "cancel" },
				{
					text: "Clear",
					style: "destructive",
					onPress: () => clear.mutate(undefined, { onSuccess: chat.reset }),
				},
			],
		);
	}
	return (
		<GlassSheet
			variant="full"
			title="Change your goals"
			followEnd
			header={
				<View style={styles.header}>
					<Pressable
						accessibilityRole="button"
						accessibilityLabel="Clear conversation"
						disabled={clear.isPending || empty}
						hitSlop={8}
						onPress={confirmClear}
						style={({ pressed }) => [
							base.pill,
							styles.clear,
							{ backgroundColor: colors.onDarkTrack },
							(pressed || clear.isPending || empty) && styles.pressed,
						]}
					>
						<Text variant="label" tone="onDark">
							Clear
						</Text>
					</Pressable>
					{caption ? (
						<Text variant="caption" tone="onDarkMuted">
							{caption}
						</Text>
					) : null}
				</View>
			}
			footer={
				<ChatComposer
					value={chat.input}
					onChange={chat.setInput}
					onSend={chat.sendInput}
					busy={chat.busy}
				/>
			}
		>
			<GoalThread chat={chat} />
		</GlassSheet>
	);
}

const styles = StyleSheet.create({
	header: { alignItems: "flex-end", gap: space.sm },
	clear: {
		alignSelf: "flex-end",
		paddingHorizontal: space.lg,
		paddingVertical: space.sm,
	},
	pressed: { opacity: 0.7 },
});
