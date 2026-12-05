import type { CounterpartyLabel, Direction } from "@moosa/shared";
import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { Chip } from "@/components/onboarding/Chip";
import { Button, Text, TextField } from "@/components/ui";
import { choicesFor, moneyCopy, NOTE_MAX, useLabel } from "@/lib/money";
import { colors, space } from "@/lib/theme";

type Props = {
	personKey: string;
	direction: Direction;
	saved: CounterpartyLabel | null;
	onSaved?: () => void;
};

/**
 * "Who's this?" (#199): quick answers and a few words of your own. A tap
 * saves at once, for every payment with this person, before and after.
 */
export function PersonPicker({ personKey, direction, saved, onSaved }: Props) {
	const label = useLabel();
	const [picked, setPicked] = useState<string | null>(saved?.category ?? null);
	const [note, setNote] = useState(saved?.note ?? "");
	useEffect(() => {
		setPicked(saved?.category ?? null);
		setNote(saved?.note ?? "");
	}, [saved?.category, saved?.note]);

	const send = (category: string) =>
		label.mutate(
			{ key: personKey, direction, category, note: note.trim() || null },
			{
				onSuccess: () => onSaved?.(),
				onError: () => setPicked(saved?.category ?? null),
			},
		);
	const noteChanged = (note.trim() || null) !== (saved?.note ?? null);

	return (
		<View style={styles.wrap}>
			<View
				accessibilityRole="radiogroup"
				accessibilityLabel={moneyCopy.askTitle}
				style={styles.chips}
			>
				{choicesFor(direction).map((c) => (
					<Chip
						key={c.category}
						role="radio"
						label={c.label}
						selected={picked === c.category}
						onPress={() => {
							setPicked(c.category);
							send(c.category);
						}}
					/>
				))}
			</View>
			{direction === "out" ? (
				<Text variant="label" tone="muted">
					{moneyCopy.notSpendingHint}
				</Text>
			) : (
				<Text variant="label" tone="muted">
					{moneyCopy.never}
				</Text>
			)}
			<TextField
				label={moneyCopy.noteLabel}
				placeholder={moneyCopy.notePlaceholder}
				value={note}
				onChangeText={setNote}
				maxLength={NOTE_MAX}
				returnKeyType="done"
				onSubmitEditing={() => {
					if (picked && noteChanged) send(picked);
				}}
				style={styles.field}
			/>
			{picked && noteChanged ? (
				<Button
					label="Save my words"
					variant="secondary"
					loading={label.isPending}
					onPress={() => send(picked)}
				/>
			) : null}
			{label.isError ? (
				<Text variant="label" tone="danger">
					{moneyCopy.saveFailed}
				</Text>
			) : null}
		</View>
	);
}

const styles = StyleSheet.create({
	wrap: { gap: space.md },
	chips: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
	field: { backgroundColor: colors.bg },
});
