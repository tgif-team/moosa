import type { PurchaseContext, PurchaseContextKind } from "@moosa/shared";
import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { Actions, Choices, Words } from "@/components/money/TeachParts";
import { Text } from "@/components/ui";
import { teachCopy } from "@/lib/money";
import { useSaveContext } from "@/lib/purchase-context";
import {
	answerNote,
	CONTEXT_CHOICES,
	contextBody,
	contextCopy,
	NOTE_MAX,
} from "@/lib/purchase-context-copy";
import { space } from "@/lib/theme";
import { dayCardCopy } from "@/lib/today-copy";

export type ContextPickerProps = {
	transactionId: string;
	/** The saved answer, or null before one is given. */
	saved: PurchaseContext | null;
	source: "card" | "transaction";
};

/**
 * "What was going on?" (#65, #235) on a purchase's screen: the same five
 * answers as Today's card. A tap chooses, Done saves; words alone are
 * enough and Moosa files them. The line under it says what was saved.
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

	const words = draft.trim();
	const changed =
		picked !== (saved?.kind ?? null) || words !== (saved?.note ?? "");
	const canDone = changed && (picked !== null || words.length > 0);
	// Words changed but the chip left as Moosa set it: let Moosa read them again.
	const kind =
		picked !== null &&
		!(
			saved?.decidedBy === "ai" &&
			picked === saved.kind &&
			words !== saved.note
		)
			? picked
			: undefined;
	const note = answerNote(saved);

	return (
		<View style={styles.wrap}>
			<Choices
				label={contextCopy.section}
				shown={CONTEXT_CHOICES.map((c) => ({ id: c.kind, label: c.label }))}
				picked={picked}
				onPick={(id) => setPicked(id as PurchaseContextKind | null)}
				moreLabel=""
			/>
			{note && !changed ? (
				<Text variant="label" tone="muted">
					{note}
				</Text>
			) : null}
			<Words
				label={contextCopy.noteLabel}
				placeholder={dayCardCopy.wordsPlaceholder}
				value={draft}
				onChange={setDraft}
				max={NOTE_MAX}
				countLine={teachCopy.charsLeft}
				done={{
					label: teachCopy.done,
					onPress: () =>
						save.mutate({
							id: transactionId,
							source,
							...contextBody(draft, kind),
						}),
					enabled: canDone,
					saving: save.isPending,
				}}
			/>
			{save.isError ? (
				<Text variant="label" tone="danger">
					{contextCopy.saveFailed}
				</Text>
			) : null}
			<Actions
				done={teachCopy.done}
				onDone={() =>
					save.mutate({
						id: transactionId,
						source,
						...contextBody(draft, kind),
					})
				}
				canDone={canDone}
				saving={save.isPending}
			/>
		</View>
	);
}

const styles = StyleSheet.create({ wrap: { gap: space.lg } });
