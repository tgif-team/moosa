import { ChatComposer } from "@/components/goals/ChatComposer";
import { GoalThread, useGoalChat } from "@/components/goals/GoalChat";
import { GlassSheet } from "@/components/ui";
import { useGoals } from "@/lib/goals";

// The goal chat, as its own dark glass layer over the Goals tab: the
// conversation scrolls in the body, following the newest message, and the
// composer stays pinned above the keyboard.
export default function GoalsChat() {
	const { data } = useGoals();
	const chat = useGoalChat(data ?? []);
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
