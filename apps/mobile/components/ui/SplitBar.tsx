import { useState } from "react";
import { Image, StyleSheet, View } from "react-native";
import type { Tier } from "@/lib/display";
import { colors, radius } from "@/lib/theme";
import { brandGradient, tierGradient } from "./gradients";

const TRACK = 10;
const GAP = 3;

/** Each slice a step quieter, so the parts tell apart without new colours. */
export const SPLIT_STRENGTH = [1, 0.72, 0.5, 0.34] as const;

export type SplitBarProps = {
	/** The slices in order, each 0..1 of the whole track; together the fill. */
	shares: readonly number[];
	tone?: Tier;
	onDark?: boolean;
	accessibilityLabel?: string;
};

/**
 * The score bar split into what made it (#266): one slice per counted part,
 * side by side, together as long as the score. The tier gradient runs across
 * the whole track, so the slices read as one bar; a hairline gap and a step
 * of strength (`SPLIT_STRENGTH`) part them. A legend swatch beside each
 * part's name (`SplitSwatch`) ties a slice to its words. Read-only.
 */
export function SplitBar({
	shares,
	tone,
	onDark = false,
	accessibilityLabel,
}: SplitBarProps) {
	const [width, setWidth] = useState(0);
	const total = Math.min(
		1,
		shares.reduce((s, x) => s + Math.max(0, x), 0),
	);
	let x = 0;
	return (
		<View
			accessible
			accessibilityRole="progressbar"
			accessibilityLabel={accessibilityLabel}
			accessibilityValue={{ min: 0, max: 100, now: Math.round(total * 100) }}
			onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
			style={[
				styles.track,
				{ backgroundColor: onDark ? colors.onDarkTrack : colors.line },
			]}
		>
			{width > 0
				? shares.map((share, i) => {
						const w = Math.max(0, share) * width;
						const left = x;
						x += w;
						if (w < 1) return null;
						return (
							<View
								// biome-ignore lint/suspicious/noArrayIndexKey: slices are positional.
								key={i}
								style={[
									styles.slice,
									{
										left: left + (i > 0 ? GAP / 2 : 0),
										width: Math.max(1, w - (i > 0 ? GAP / 2 : 0) - GAP / 2),
										opacity: SPLIT_STRENGTH[i] ?? 0.3,
									},
								]}
							>
								<Image
									source={tone ? tierGradient[tone] : brandGradient}
									resizeMode="stretch"
									style={{ width, height: TRACK, marginLeft: -left }}
								/>
							</View>
						);
					})
				: null}
		</View>
	);
}

/** The small key beside a part's name: the same gradient at its slice's strength. */
export function SplitSwatch({ index, tone }: { index: number; tone?: Tier }) {
	return (
		<View style={[styles.swatch, { opacity: SPLIT_STRENGTH[index] ?? 0.3 }]}>
			<Image
				source={tone ? tierGradient[tone] : brandGradient}
				resizeMode="stretch"
				style={styles.swatchFill}
			/>
		</View>
	);
}

const styles = StyleSheet.create({
	track: {
		height: TRACK,
		borderRadius: radius.pill,
		overflow: "hidden",
	},
	slice: {
		position: "absolute",
		top: 0,
		bottom: 0,
		borderRadius: radius.pill,
		overflow: "hidden",
	},
	swatch: {
		width: 10,
		height: 10,
		borderRadius: radius.pill,
		overflow: "hidden",
	},
	swatchFill: { width: 10, height: 10 },
});
