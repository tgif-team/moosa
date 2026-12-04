import { useState } from "react";
import { Image, StyleSheet, View } from "react-native";
import type { Tier } from "@/lib/display";
import { colors, radius } from "@/lib/theme";
import { brandGradient, tierGradient } from "./gradients";

const TRACK = 8;

export type ScoreBarProps = {
	/** 0..1; use scoreFraction() or learningFraction() from lib/display. */
	value: number;
	/** Tier gradient for a score; omit for the brand gradient (learning). */
	tone?: Tier;
	onDark?: boolean;
	accessibilityLabel?: string;
};

// A read-only gradient bar (an indicator, not a slider: no thumb, nothing to
// drag). The violet-to-lilac gradient spans the whole track and is clipped by
// the fill, so a low score shows only the deep-violet start of it.
export function ScoreBar({
	value,
	tone,
	onDark = false,
	accessibilityLabel,
}: ScoreBarProps) {
	const [width, setWidth] = useState(0);
	const v = Number.isNaN(value) ? 0 : Math.min(1, Math.max(0, value));
	const fill = width * v;

	return (
		<View
			accessible
			accessibilityRole="progressbar"
			accessibilityLabel={accessibilityLabel}
			accessibilityValue={{ min: 0, max: 100, now: Math.round(v * 100) }}
			style={styles.wrap}
			onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
		>
			<View
				style={[
					styles.track,
					{ backgroundColor: onDark ? colors.onDarkTrack : colors.line },
				]}
			>
				<View style={[styles.fill, { width: fill }]}>
					<Image
						source={tone ? tierGradient[tone] : brandGradient}
						resizeMode="stretch"
						style={{ width, height: TRACK }}
					/>
				</View>
			</View>
		</View>
	);
}

const styles = StyleSheet.create({
	wrap: { alignSelf: "stretch" },
	track: { height: TRACK, borderRadius: radius.pill, overflow: "hidden" },
	fill: { height: TRACK, overflow: "hidden", borderRadius: radius.pill },
});
