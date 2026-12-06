import { GOAL_CHIPS, pickChip } from "@/lib/onboarding/goals";
import { ChipGroup } from "./ChipGroup";
import { Field } from "./Field";

/** The goal question and the line under it. */
export const GOAL_QUESTION = "What would make money feel better?";
export const GOAL_WHY = "Pick any that fit.";

export type GoalWordsProps = {
	chips: readonly string[];
	onChipsChange: (chips: string[]) => void;
	text: string;
	onTextChange: (text: string) => void;
};

// The goal's chips and "Or in your own words" field (issue #12).
export function GoalWords({
	chips,
	onChipsChange,
	text,
	onTextChange,
}: GoalWordsProps) {
	return (
		<>
			<ChipGroup
				accessibilityLabel="What would make money feel better"
				options={GOAL_CHIPS}
				selected={chips}
				onToggle={(c) => onChipsChange(pickChip(chips, c))}
			/>
			<Field
				label="Or in your own words"
				lines={2}
				maxLines={4}
				placeholder="e.g. a summer trip without stress"
				value={text}
				onChangeText={onTextChange}
				maxLength={1000}
			/>
		</>
	);
}
