import { GOAL_CHIPS, GOAL_OWN_LIMITS, pickChip } from "@/lib/onboarding/goals";
import { ChipInput } from "./ChipInput";

/** The goal question. */
export const GOAL_QUESTION = "What would make money feel better?";

export type GoalWordsProps = {
	chips: readonly string[];
	onChipsChange: (chips: string[]) => void;
	own: readonly string[];
	onOwnChange: (own: string[]) => void;
	typed: string;
	onTypedChange: (typed: string) => void;
	onError: (message: string | null) => void;
};

// The goal's chips, with your own words added as chips (issue #12).
export function GoalWords({
	chips,
	onChipsChange,
	own,
	onOwnChange,
	typed,
	onTypedChange,
	onError,
}: GoalWordsProps) {
	return (
		<ChipInput
			groupLabel="What would make money feel better"
			options={GOAL_CHIPS}
			selected={chips}
			onToggle={(c) => {
				onChipsChange(pickChip(chips, c));
				return true;
			}}
			custom={own}
			onCustomChange={onOwnChange}
			typed={typed}
			onTypedChange={onTypedChange}
			limits={GOAL_OWN_LIMITS}
			fieldLabel="Or in your own words"
			placeholder="e.g. a summer trip without stress"
			onError={onError}
		/>
	);
}
