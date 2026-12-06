import type { CreateGoal, MoosaActionType } from "@moosa/shared";
import { View } from "react-native";
import { Button, Card, Text } from "@/components/ui";
import type { CardState } from "@/lib/inbox";
import { space } from "@/lib/theme";
import { GoalDraftCard } from "./GoalDraftCard";

// A card Moosa offers in the thread. A goal it drafted (add or change) is the
// goal card itself, editable before confirming; anything else is a plain
// line with one button.
export function ActionCard({
	title,
	detail,
	confirm,
	action,
	goal,
	sent = null,
	state,
	busy,
	onConfirm,
}: {
	title: string;
	detail: string | null;
	confirm: string;
	action?: MoosaActionType;
	/** The goal a goal_add or goal_update card drafted. */
	goal?: CreateGoal | null;
	/** The edited goal the user last confirmed this card with. */
	sent?: CreateGoal | null;
	state: CardState;
	busy: boolean;
	onConfirm: (goal?: CreateGoal) => void;
}) {
	if (goal && (action === "goal_add" || action === "goal_update"))
		return (
			<GoalDraftCard
				draft={goal}
				sent={sent}
				detail={detail}
				confirm={confirm}
				added={action === "goal_add"}
				state={state}
				busy={busy}
				onConfirm={onConfirm}
			/>
		);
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
						onPress={() => onConfirm()}
						loading={busy}
						disabled={busy}
					/>
				)}
			</View>
		</Card>
	);
}
