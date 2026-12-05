import { Card, Text } from "@/components/ui";
import { GOAL_CHIPS, pickChip } from "@/lib/onboarding/goals";
import { ChipGroup } from "./ChipGroup";
import { Field } from "./Field";

/** The goal question, shared by the signed-out words screen and the goal step. */
export const GOAL_QUESTION = "What would make money feel better?";
export const GOAL_WHY = "Pick one, or say it in your own words.";

export type GoalWordsProps = {
	chips: readonly string[];
	onChipsChange: (chips: string[]) => void;
	text: string;
	onTextChange: (text: string) => void;
	/** Moosa's question when the words were too vague to draft from. */
	followUp?: string | null;
};

// The goal's chips and "Or in your own words" field (issue #12). One
// implementation for both halves of the goal step, so they never drift.
export function GoalWords({
	chips,
	onChipsChange,
	text,
	onTextChange,
	followUp,
}: GoalWordsProps) {
	return (
		<>
			<ChipGroup
				accessibilityLabel="What would make money feel better"
				options={GOAL_CHIPS}
				selected={chips}
				single
				onToggle={(c) => onChipsChange(pickChip(chips, c))}
			/>
			{followUp ? (
				<Card variant="alt">
					<Text variant="body">{followUp}</Text>
				</Card>
			) : null}
			<Field
				label="Or in your own words"
				lines={2}
				maxLines={4}
				placeholder="e.g. a summer trip without stress"
				value={text}
				onChangeText={onTextChange}
				maxLength={1000}
				autoFocus={Boolean(followUp)}
			/>
		</>
	);
}
