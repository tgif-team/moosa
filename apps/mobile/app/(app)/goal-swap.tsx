import { GlassSheet, Group, GroupRow, Text } from "@/components/ui";
import { describeGoal, savingPurpose } from "@/lib/display";
import { swapPick } from "@/lib/goal-chat";
import { useGoals } from "@/lib/goals";

export default function GoalSwap() {
	const goals = useGoals().data ?? [];
	return (
		<GlassSheet
			header={
				<Text variant="title" accessibilityRole="header">
					Use it instead of
				</Text>
			}
		>
			{(close) => (
				<Group>
					{goals.map((old) => {
						const { kind, title } = describeGoal(old);
						const purpose = savingPurpose(old);
						return (
							<GroupRow
								key={old.id}
								title={title}
								detail={purpose ? `${kind}, ${purpose}` : kind}
								onPress={() => {
									const pick = swapPick.current;
									swapPick.current = null;
									close();
									pick?.(old);
								}}
							/>
						);
					})}
				</Group>
			)}
		</GlassSheet>
	);
}
