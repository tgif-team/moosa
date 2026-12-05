import type { PurchaseContext, PurchaseContextKind } from "@moosa/shared";
import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { Chip } from "@/components/onboarding/Chip";
import { Button, Text, TextField } from "@/components/ui";
import { useSaveContext } from "@/lib/purchase-context";
import {
	answerNote,
	CONTEXT_CHOICES,
	canSaveNote,
	contextBody,
	contextCopy,
	NOTE_MAX,
} from "@/lib/purchase-context-copy";
import { colors, space } from "@/lib/theme";

export type ContextPickerProps = {
	transactionId: string;
	/** The saved answer, or null before one is given. */
	saved: PurchaseContext | null;
	source: "card" | "transaction";
};

/**
 * "What was going on?" (#65): five quick answers and an optional few words.
 * Used on Today's "Before your score settles" card and on a purchase's
 * screen. A tap saves at once; the score is fetched again.
 */
export function ContextPicker({
	transactionId,
	saved,
	source,
}: ContextPickerProps) {
	const save = useSaveContext();
	const [draft, setDraft] = useState(saved?.note ?? "");
	const [picked, setPicked] = useState<PurchaseContextKind | null>(
		saved?.kind ?? null,
	);
	// A fresh answer from the server (the AI's pick, another screen) wins.
	useEffect(() => {
		setPicked(saved?.kind ?? null);
		setDraft(saved?.note ?? "");
	}, [saved?.kind, saved?.note]);

	const send = (kind?: PurchaseContextKind) =>
		save.mutate(
			{ id: transactionId, source, ...contextBody(draft, kind) },
			{ onError: () => setPicked(saved?.kind ?? null) },
		);
	const userKind =
		saved?.decidedBy === "user" ? (saved.kind ?? undefined) : undefined;
	const note = answerNote(saved);

	return (
		<View style={styles.wrap}>
			<View
				accessibilityRole="radiogroup"
				accessibilityLabel={contextCopy.section}
				style={styles.chips}
			>
				{CONTEXT_CHOICES.map((c) => (
					<Chip
						key={c.kind}
						role="radio"
						label={c.label}
						selected={picked === c.kind}
						onPress={() => {
							setPicked(c.kind);
							send(c.kind);
						}}
					/>
				))}
			</View>
			{note ? (
				<Text variant="label" tone="muted">
					{note}
				</Text>
			) : null}
			<TextField
				label={contextCopy.noteLabel}
				placeholder={contextCopy.notePlaceholder}
				value={draft}
				onChangeText={setDraft}
				maxLength={NOTE_MAX}
				returnKeyType="done"
				onSubmitEditing={() => {
					if (canSaveNote(draft, saved)) send(userKind);
				}}
				style={styles.field}
			/>
			{canSaveNote(draft, saved) ? (
				<Button
					label={contextCopy.saveNote}
					variant="secondary"
					loading={save.isPending}
					onPress={() => send(userKind)}
				/>
			) : null}
			{save.isError ? (
				<Text variant="label" tone="danger">
					{contextCopy.saveFailed}
				</Text>
			) : null}
		</View>
	);
}

const styles = StyleSheet.create({
	wrap: { gap: space.md },
	chips: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
	// The card is white, so the field sits on the page colour to be seen.
	field: { backgroundColor: colors.bg },
});
