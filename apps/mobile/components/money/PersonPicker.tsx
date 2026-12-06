import type {
	CategoryGuess,
	CounterpartyLabel,
	Direction,
} from "@moosa/shared";
import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { Chip } from "@/components/onboarding/Chip";
import { Button, Text, TextField } from "@/components/ui";
import { categoryLabel } from "@/lib/display";
import {
	aidLines,
	choicesFor,
	moneyCopy,
	NOTE_MAX,
	useAids,
	useLabel,
} from "@/lib/money";
import { colors, space } from "@/lib/theme";

type Props = {
	personKey: string;
	direction: Direction;
	saved: CounterpartyLabel | null;
	guess?: CategoryGuess | null;
	onSaved?: () => void;
};

/**
 * "Who's this?" (#199): quick answers and a few words of your own. A tap
 * saves at once, for every payment with this person, before and after.
 */
export function PersonPicker({
	personKey,
	direction,
	saved,
	guess,
	onSaved,
}: Props) {
	const label = useLabel();
	const [picked, setPicked] = useState<string | null>(
		saved?.category ?? guess?.category ?? null,
	);
	const [aidsOpen, setAidsOpen] = useState(false);
	const aids = useAids(aidsOpen ? personKey : null);
	const [note, setNote] = useState(saved?.note ?? "");
	useEffect(() => {
		setPicked(saved?.category ?? guess?.category ?? null);
		setNote(saved?.note ?? "");
	}, [saved?.category, saved?.note, guess?.category]);

	const send = (category: string) =>
		label.mutate(
			{ key: personKey, direction, category, note: note.trim() || null },
			{
				onSuccess: () => onSaved?.(),
				onError: () => setPicked(saved?.category ?? guess?.category ?? null),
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
				{choicesFor(direction, guess).map((c) => (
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
				{direction === "out" && !saved ? (
					<Chip
						label={moneyCopy.notSure}
						selected={aidsOpen}
						onPress={() => setAidsOpen(!aidsOpen)}
					/>
				) : null}
			</View>
			{guess && !saved ? (
				<Text variant="label" tone="muted">
					{moneyCopy.guess(categoryLabel(guess.category), guess.why)}
				</Text>
			) : null}
			{aidsOpen && direction === "out" && !saved ? (
				<View style={styles.aids}>
					{aids.data?.purchases.map((aid) => {
						const l = aidLines(aid);
						return (
							<View key={aid.occurredAt + aid.amount.amount} style={styles.aid}>
								<Text variant="body">{l.when}</Text>
								{l.calendar ? (
									<Text variant="label" tone="muted">
										{l.calendar}
									</Text>
								) : null}
								{l.thatDay ? (
									<Text variant="label" tone="muted">
										{l.thatDay}
									</Text>
								) : null}
							</View>
						);
					})}
					{aids.isError ? (
						<Text variant="label" tone="muted">
							{moneyCopy.aidsFailed}
						</Text>
					) : null}
					<Button
						label={moneyCopy.dontRemember}
						variant="secondary"
						loading={label.isPending}
						onPress={() => {
							setPicked("dont_remember");
							send("dont_remember");
						}}
					/>
				</View>
			) : null}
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
	aids: { gap: space.sm },
	aid: { gap: space.xs },
	field: { backgroundColor: colors.bg },
});
