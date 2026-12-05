import type { KnowsLine } from "@moosa/shared";
import { StyleSheet, View } from "react-native";
import { RowAction, Text } from "@/components/ui";
import { space } from "@/lib/theme";

export function KnowsLineRow({
	line,
	onTakeBack,
}: {
	line: KnowsLine;
	onTakeBack: (remove: NonNullable<KnowsLine["remove"]>) => void;
}) {
	const { remove } = line;
	return (
		<View style={[styles.row, remove && styles.rowWithAction]}>
			<Text variant="amount" tone="onDark">
				{line.text}
			</Text>
			{line.evidence ? (
				<Text variant="label" tone="onDarkMuted">
					{line.evidence}
				</Text>
			) : null}
			<Text variant="label" tone="onDarkMuted">
				{line.source}
			</Text>
			{line.effect ? (
				<Text variant="label" tone="onDarkMuted">
					{line.effect}
				</Text>
			) : null}
			{remove ? (
				<View style={styles.action}>
					<RowAction
						label={remove.type === "person" ? "Forget this" : "That's not me"}
						accessibilityLabel={`${remove.type === "person" ? "Forget this" : "That's not me"}: ${line.text}`}
						onPress={() => onTakeBack(remove)}
					/>
				</View>
			) : null}
		</View>
	);
}

const styles = StyleSheet.create({
	row: {
		gap: 2,
		paddingHorizontal: space.lg,
		paddingVertical: space.md,
	},
	// The action is 44pt tall for the finger, so it already leaves room
	// under its label; the row's own padding there would double it.
	rowWithAction: { paddingBottom: 0 },
	action: { alignItems: "flex-start" },
});
