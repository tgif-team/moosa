import { useState } from "react";
import { Image, StyleSheet, View } from "react-native";
import type { Tier } from "@/lib/display";
import { base, colors, space } from "@/lib/theme";
import { tierGradient } from "./gradients";
import { Text } from "./Text";

export type TagProps = {
	label: string;
	/** A tier tag gets that tier's gradient fill with white text. */
	tone?: Tier;
	/** Without a tone: solid is white on ink, soft is ink on light grey. */
	variant?: "solid" | "soft";
};

export function Tag({ label, tone, variant = "solid" }: TagProps) {
	// The gradient is sized in points from the measured chip: a bundled image
	// ignores percentage/absolute-fill sizing and keeps its intrinsic 360×8.
	const [size, setSize] = useState({ width: 0, height: 0 });
	const onDarkText = tone !== undefined || variant === "solid";
	return (
		<View
			onLayout={
				tone
					? (e) => {
							const { width, height } = e.nativeEvent.layout;
							setSize({ width, height });
						}
					: undefined
			}
			style={[
				base.pill,
				styles.tag,
				{
					// Tier tags show ink until measured, so white text never sits
					// on a white card.
					backgroundColor:
						tone || variant === "solid" ? colors.text : colors.surfaceAlt,
				},
			]}
		>
			{tone && size.width > 0 ? (
				<Image
					source={tierGradient[tone]}
					resizeMode="stretch"
					style={[styles.fill, size]}
				/>
			) : null}
			{/* Sentence case whatever the caller passed, so every tag matches. */}
			<Text variant="tag" tone={onDarkText ? "onDark" : "default"}>
				{label.charAt(0).toUpperCase() + label.slice(1)}
			</Text>
		</View>
	);
}

const styles = StyleSheet.create({
	tag: {
		paddingHorizontal: space.sm,
		paddingVertical: space.xs,
		alignSelf: "flex-start",
		overflow: "hidden",
	},
	fill: { position: "absolute", top: 0, left: 0 },
});
