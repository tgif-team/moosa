import { memo } from "react";
import { StyleSheet, View } from "react-native";
import { Text } from "@/components/ui";
import type { TextTone } from "@/components/ui/Text";
import { space } from "@/lib/theme";
import { type LightBlock, parseLight } from "./light";

const spansOf = (b: LightBlock) =>
	b.spans.map((s, i) => (
		// biome-ignore lint/suspicious/noArrayIndexKey: spans of a fixed message never reorder
		<Text key={i} style={s.bold ? styles.bold : undefined}>
			{s.text}
		</Text>
	));

export const LightText = memo(function LightText({
	text,
	tone,
}: {
	text: string;
	tone?: TextTone;
}) {
	return (
		<View style={styles.blocks}>
			{parseLight(text).map((b, i) => (
				// biome-ignore lint/suspicious/noArrayIndexKey: blocks of a fixed message never reorder
				<View key={i} style={styles.block}>
					{b.kind === "para" ? (
						<Text variant="body" tone={tone} style={styles.item}>
							{spansOf(b)}
						</Text>
					) : (
						<>
							<Text variant="body" tone={tone} style={styles.marker}>
								{b.kind === "bullet" ? "•" : `${b.n}.`}
							</Text>
							<Text variant="body" tone={tone} style={styles.item}>
								{spansOf(b)}
							</Text>
						</>
					)}
				</View>
			))}
		</View>
	);
});

const styles = StyleSheet.create({
	blocks: { gap: space.xs },
	block: { flexDirection: "row", gap: space.sm },
	marker: { minWidth: 14 },
	item: { flex: 1 },
	bold: { fontWeight: "600" },
});
