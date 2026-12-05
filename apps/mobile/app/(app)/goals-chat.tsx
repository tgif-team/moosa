import { ChatComposer } from "@/components/goals/ChatComposer";
import { GoalThread, useGoalChat } from "@/components/goals/GoalChat";
import { GlassSheet, Loading } from "@/components/ui";
import { useGoals } from "@/lib/goals";
import { useGoalRoomId } from "@/lib/moosa";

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
	return (
		<GlassSheet
			variant="full"
			title="Change your goals"
			followEnd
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
