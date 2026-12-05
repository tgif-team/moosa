import { Image, StyleSheet, View } from "react-native";
import type { Tier } from "@/lib/display";
import { colors, radius } from "@/lib/theme";
import { brandGradient, tierGradient } from "./gradients";

const WIDTH = 12;

export type ScoreColumnProps = {
	/** 0..1, filled from the bottom; 0 draws the empty track only. */
	value: number;
	/** Tier gradient for a score; omit for the brand gradient. */
	tone?: Tier;
	/** Track height in points. */
	height?: number;
	/** Track width in points. */
	width?: number;
};

// The upright sibling of ScoreBar: the same track, radius and gradient
// images, filling from the bottom. Decorative: the caller labels it.
export function ScoreColumn({
	value,
	tone,
	height = 64,
	width = WIDTH,
}: ScoreColumnProps) {
	const v = Number.isNaN(value) ? 0 : Math.min(1, Math.max(0, value));
	const fill = height * v;
	return (
		<View
			importantForAccessibility="no-hide-descendants"
			accessibilityElementsHidden
			style={[styles.track, { height, width }]}
		>
			{fill > 0 ? (
				<View style={[styles.fill, { height: fill, width }]}>
					{/* The gradient image runs left to right, so it is laid out as
					    wide as the track is tall and turned a quarter: its start
					    sits at the bottom, and a low score shows only the deep end.
					    Sized in points: a bundled image ignores percentages. */}
					<Image
						source={tone ? tierGradient[tone] : brandGradient}
						resizeMode="stretch"
						style={{
							position: "absolute",
							width: height,
							height: width,
							left: (width - height) / 2,
							top: fill - height / 2 - width / 2,
							transform: [{ rotate: "-90deg" }],
						}}
					/>
				</View>
			) : null}
		</View>
	);
}

const styles = StyleSheet.create({
	track: {
		backgroundColor: colors.line,
		borderRadius: radius.pill,
		overflow: "hidden",
		justifyContent: "flex-end",
	},
	fill: {
		borderRadius: radius.pill,
		overflow: "hidden",
	},
});
