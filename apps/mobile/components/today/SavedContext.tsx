import type { PurchaseContext } from "@moosa/shared";
import { StyleSheet, View } from "react-native";
import { Button, Text } from "@/components/ui";
import { useRemoveContext } from "@/lib/purchase-context";
import { contextCopy, kindLabel } from "@/lib/purchase-context-copy";
import { space } from "@/lib/theme";

/**
 * A reason saved in Ask Moosa on a purchase too old to edit: read-only, with
 * a way to take it off.
 */
export function SavedContext({
	transactionId,
	saved,
}: {
	transactionId: string;
	saved: PurchaseContext;
}) {
	const remove = useRemoveContext();
	return (
		<View style={styles.wrap}>
			{saved.kind ? <Text variant="body">{kindLabel(saved.kind)}</Text> : null}
			{saved.note ? <Text variant="body">{saved.note}</Text> : null}
			<Button
				label={contextCopy.remove}
				variant="secondary"
				loading={remove.isPending}
				onPress={() => remove.mutate(transactionId)}
			/>
			{remove.isError ? (
				<Text variant="label" tone="danger">
					{contextCopy.removeFailed}
				</Text>
			) : null}
		</View>
	);
}

const styles = StyleSheet.create({ wrap: { gap: space.md } });
