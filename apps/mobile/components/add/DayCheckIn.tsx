import {
	CHECKIN_FEEL_LABELS,
	CHECKIN_FEELS,
	CHECKIN_NOTE_MAX,
	type Checkin,
	type CheckinFeel,
} from "@moosa/shared";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { Chip } from "@/components/onboarding/Chip";
import { Field } from "@/components/onboarding/Field";
import { Button, Text } from "@/components/ui";
import { addCopy } from "@/lib/add";
import { useSaveCheckin } from "@/lib/checkin";
import { settled, tap } from "@/lib/haptics";
import { space } from "@/lib/theme";

/**
 * Today's check-in from the "+" sheet (#236): how the day feels and a line
 * for yourself, the same check-in Today asks about yesterday (#66). A saved
 * one opens filled in, and its tags stay as they are.
 */
export function DayCheckIn({
	date,
	saved,
	onDone,
}: {
	date: string;
	saved: Checkin | null;
	onDone: () => void;
}) {
	const save = useSaveCheckin(date);
	const [feel, setFeel] = useState<CheckinFeel | null>(saved?.feel ?? null);
	const [note, setNote] = useState(saved?.note ?? "");
	const changed =
		feel !== null &&
		(feel !== saved?.feel || note.trim() !== (saved?.note ?? ""));

	const submit = () => {
		if (!feel || !changed) return;
		save.mutate(
			{ feel, tags: saved?.tags ?? [], note: note.trim() || null },
			{
				onSuccess: () => {
					settled();
					onDone();
				},
			},
		);
	};

	return (
		<View style={styles.wrap}>
			<Text variant="body" tone="muted">
				{addCopy.dayWhy}
			</Text>
			<View
				accessibilityRole="radiogroup"
				accessibilityLabel={addCopy.dayScale}
				style={styles.chips}
			>
				{CHECKIN_FEELS.map((f) => (
					<Chip
						key={f}
						role="radio"
						label={CHECKIN_FEEL_LABELS[f]}
						selected={feel === f}
						onPress={() => {
							tap();
							setFeel(f);
						}}
					/>
				))}
			</View>
			<View style={styles.group}>
				<Field
					label={addCopy.dayNoteLabel}
					placeholder={addCopy.dayNotePlaceholder}
					value={note}
					onChangeText={setNote}
					maxLength={CHECKIN_NOTE_MAX}
					returnKeyType="done"
					onSubmitEditing={submit}
					revealBelow={120}
				/>
				<Text variant="label" tone="faint">
					{addCopy.dayNotePrivacy}
				</Text>
			</View>
			{save.isError ? (
				<Text variant="label" tone="danger">
					{addCopy.daySaveFailed}
				</Text>
			) : null}
			<Button
				label={saved && !changed ? addCopy.daySaved : addCopy.daySave}
				disabled={!changed}
				loading={save.isPending}
				onPress={submit}
			/>
		</View>
	);
}

const styles = StyleSheet.create({
	wrap: { gap: space.xl },
	group: { gap: space.sm },
	chips: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
});
