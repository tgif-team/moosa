import { StyleSheet, View } from "react-native";
import { Card, Text } from "@/components/ui";
import { fineMessage } from "@/lib/patterns";
import { base, space } from "@/lib/theme";
import { TextLink } from "./TextLink";

// Right after "Fine for me": what it did, and the way back. It stays until
// you leave the tab, so a mistaken tap costs one more tap, not the category.
export function SetAside({
	category,
	onUndo,
	undoing,
}: {
	category: string;
	onUndo: () => void;
	undoing: boolean;
}) {
	return (
		<Card variant="alt" style={[base.row, styles.card]}>
			<View style={styles.words}>
				<Text variant="body" accessibilityLiveRegion="polite">
					{fineMessage(category)}
				</Text>
			</View>
			<TextLink label={undoing ? "Undoing…" : "Undo"} onPress={onUndo} />
		</Card>
	);
}

const styles = StyleSheet.create({
	card: { gap: space.md, paddingVertical: space.xs },
	words: { flex: 1 },
});
