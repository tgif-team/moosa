import { Chip } from "@/components/onboarding/Chip";
import { ListRow, Tag } from "@/components/ui";
import { useSetTrained, useWorkoutToday } from "@/lib/gym";

/**
 * "Trained today" (#145): one quiet row on Today, only for someone with a
 * gym membership in their purchases. One tap marks today as a training day,
 * another undoes it. No tap means nothing is assumed.
 */
export function TrainedToday() {
	const today = useWorkoutToday();
	const set = useSetTrained();
	const data = today.data;
	if (!data?.potentiallyTrains) return null;

	if (data.trained === "recorded")
		return (
			<ListRow
				subtitle="Workout recorded"
				title="Trained today"
				trailing={<Tag label="Counted" variant="soft" />}
			/>
		);

	const trained = data.trained === "user";
	const subtitle = set.isError
		? "That didn't save. Try again."
		: trained
			? "Counted for today. Tap again to undo."
			: (data.merchant ?? "Your gym");
	return (
		<ListRow
			subtitle={subtitle}
			title={trained ? "Trained today" : "Did you train today?"}
			trailing={
				<Chip
					label={trained ? "Trained" : "I trained"}
					selected={trained}
					onPress={() => {
						if (!set.isPending) set.mutate(!trained);
					}}
				/>
			}
		/>
	);
}
