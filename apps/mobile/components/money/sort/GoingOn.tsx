import type { PurchaseContext, PurchaseContextKind } from "@moosa/shared";
import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { Card, Icon, Text } from "@/components/ui";
import { settled } from "@/lib/haptics";
import { useSaveContext } from "@/lib/purchase-context";
import {
	answerNote,
	CONTEXT_CHOICES,
	contextCopy,
} from "@/lib/purchase-context-copy";
import { RECEIPT_MS, sortCopy } from "@/lib/sort-core";
import { colors, space } from "@/lib/theme";
import { SortChips } from "./SortChips";

/**
 * "What was going on?" (#65, #317) on a purchase's screen: the same answers
 * as Today's card, and a tap saves at once with "Saved" beside the title.
 * Words written earlier stay as they are.
 */
export function GoingOn({
	transactionId,
	saved,
}: {
	transactionId: string;
	saved: PurchaseContext | null;
}) {
	const save = useSaveContext();
	const [picked, setPicked] = useState<PurchaseContextKind | null>(
		saved?.kind ?? null,
	);
	const [done, setDone] = useState(false);
	useEffect(() => setPicked(saved?.kind ?? null), [saved?.kind]);
	const note = answerNote(saved);
	return (
		<Card style={styles.card}>
			<View style={styles.head}>
				<Text variant="title" style={styles.flex}>
					{contextCopy.section}
				</Text>
				{save.isPending ? (
					<Text variant="label">{sortCopy.saving}</Text>
				) : done ? (
					<View style={styles.saved}>
						<Icon
							name="checkmark"
							size={11}
							weight="bold"
							color={colors.text}
						/>
						<Text variant="label" tone="default">
							{sortCopy.saved}
						</Text>
					</View>
				) : null}
			</View>
			<SortChips
				label={contextCopy.section}
				choices={CONTEXT_CHOICES.map((c) => ({ id: c.kind, label: c.label }))}
				picked={picked}
				suggested={null}
				onPick={(c) => {
					const was = picked;
					const kind = c.id as PurchaseContextKind;
					setPicked(kind);
					save.mutate(
						{
							id: transactionId,
							source: "transaction",
							kind,
							note: saved?.note ?? null,
						},
						{
							onSuccess: () => {
								settled();
								setDone(true);
								setTimeout(() => setDone(false), RECEIPT_MS);
							},
							onError: () => setPicked(was),
						},
					);
				}}
			/>
			{saved?.note ? (
				<Text variant="body" tone="muted">
					{`“${saved.note}”`}
				</Text>
			) : null}
			{note ? (
				<Text variant="label" tone="muted">
					{note}
				</Text>
			) : null}
			{save.isError ? (
				<Text variant="label" tone="danger">
					{contextCopy.saveFailed}
				</Text>
			) : null}
		</Card>
	);
}

const styles = StyleSheet.create({
	card: { gap: space.md },
	head: { flexDirection: "row", alignItems: "center", gap: space.sm },
	flex: { flex: 1 },
	saved: { flexDirection: "row", alignItems: "center", gap: 4 },
});
