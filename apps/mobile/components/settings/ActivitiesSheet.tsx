import { useEffect, useState } from "react";
import { Sheet, SheetNote } from "@/components/connections/Sheet";
import { ChipGroup, toggle } from "@/components/onboarding/ChipGroup";
import { Field } from "@/components/onboarding/Field";
import { Group, GroupRow, Loading } from "@/components/ui";
import { errorText, LATER } from "@/lib/connections-data";
import { ACTIVITY_CHIPS } from "@/lib/onboarding/calendar";
import { useActivities, useSaveActivities } from "@/lib/settings-data";
import { activitiesDetail } from "@/lib/settings-hub";

const sameList = (a: readonly string[], b: readonly string[]) =>
	a.length === b.length && a.every((x) => b.includes(x));

// "What you do": the activity chips and a few words, kept together and
// saved with one row that only shows when something changed.
export function ActivitiesSheet() {
	const query = useActivities();
	const save = useSaveActivities();
	const saved = query.data;
	const [chips, setChips] = useState<string[]>([]);
	const [note, setNote] = useState("");
	const [loaded, setLoaded] = useState(false);
	const [done, setDone] = useState(false);

	// Take the saved answers once, so a refetch never overwrites typing.
	useEffect(() => {
		if (saved && !loaded) {
			setChips(saved.chips);
			setNote(saved.note);
			setLoaded(true);
		}
	}, [saved, loaded]);

	const changed =
		saved !== undefined &&
		(!sameList(chips, saved.chips) || note.trim() !== saved.note);
	const options = [
		...ACTIVITY_CHIPS,
		...(saved?.chips ?? []).filter(
			(c) => !(ACTIVITY_CHIPS as readonly string[]).includes(c),
		),
	];

	function submit() {
		setDone(false);
		const trimmed = note.trim();
		save.mutate(
			{ chips, note: trimmed },
			{
				onSuccess: () => {
					setNote(trimmed);
					setDone(true);
				},
			},
		);
	}

	return (
		<Sheet
			icon="figure.walk"
			title="What you do"
			status={activitiesDetail(saved?.chips ?? [], saved?.note ?? "")}
			on={(saved?.chips.length ?? 0) > 0 || Boolean(saved?.note.trim())}
			about="So Moosa can tell a usual week from yours. Pick what fits."
		>
			{!loaded ? (
				query.isError ? (
					<SheetNote text={LATER} error />
				) : (
					<Loading delay={400} />
				)
			) : (
				<>
					<ChipGroup
						accessibilityLabel="What you do"
						options={options}
						selected={chips}
						onToggle={(c) => {
							setDone(false);
							setChips((list) => toggle(list, c));
						}}
					/>
					<Field
						label="Anything else? (optional)"
						lines={2}
						value={note}
						onChangeText={(t) => {
							setDone(false);
							setNote(t);
						}}
						maxLength={500}
					/>
					{changed ? (
						<Group>
							<GroupRow
								icon="checkmark"
								title="Save"
								onPress={submit}
								busy={save.isPending}
							/>
						</Group>
					) : null}
					<SheetNote text={done && !changed ? "Saved." : null} />
					<SheetNote
						text={save.isError ? errorText(save.error, LATER) : null}
						error
					/>
				</>
			)}
		</Sheet>
	);
}
