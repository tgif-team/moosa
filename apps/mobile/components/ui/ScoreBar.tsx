import { useState } from "react";
import { Image, StyleSheet, View } from "react-native";
import type { Tier } from "@/lib/display";
import { colors, radius } from "@/lib/theme";
import { brandGradient, tierGradient } from "./gradients";

const TRACK = 8;
const GAP = 2;
/** The least of the gradient left showing beside an ink lead, in points. */
const MIN_PART = 4;

export type ScoreBarProps = {
	/** 0..1; use scoreFraction() or learningFraction() from lib/display. */
	value: number;
	/** Tier gradient for a score; omit for the brand gradient (learning). */
	tone?: Tier;
	/**
	 * 0..value: this much of the fill is drawn in ink, and only the rest in the
	 * gradient. For "so far, and of that, this day": earlier days are the ink.
	 */
	lead?: number;
	/**
	 * Draw the part after `value` in ink too: the other side of a choice. The
	 * bar is then always full, split where `value` ends.
	 */
	rest?: boolean;
	onDark?: boolean;
	accessibilityLabel?: string;
};

// A read-only gradient bar (an indicator, not a slider: no thumb, nothing to
// drag). The violet-to-lilac gradient spans the whole track and is clipped by
// the fill, so a low score shows only the deep-violet start of it.
export function ScoreBar({
	value,
	tone,
	lead = 0,
	rest = false,
	onDark = false,
	accessibilityLabel,
}: ScoreBarProps) {
	const [width, setWidth] = useState(0);
	const v = Number.isNaN(value) ? 0 : Math.min(1, Math.max(0, value));
	const fill = width * v;
	const ink = onDark ? colors.onDark : colors.text;
	const gap = onDark ? colors.ink : colors.surface;
	// The ink lead never squeezes the gradient below a visible sliver, and a
	// lead too thin to show past its own hairline is not drawn at all.
	const l = Number.isNaN(lead) ? 0 : Math.max(0, lead);
	const before =
		l >= v ? fill : Math.min(width * l, Math.max(0, fill - MIN_PART));
	const showLead = before >= GAP * 2;
	const after = rest ? width - fill : 0;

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
				<View
					style={[
						styles.fill,
						{ width: fill },
						// Squared off where the ink of the other side takes over.
						after >= GAP * 2 && styles.flat,
					]}
				>
					<Image
						source={tone ? tierGradient[tone] : brandGradient}
						resizeMode="stretch"
						style={{ width, height: TRACK }}
					/>
				</View>
				{showLead ? (
					<View
						style={[
							styles.part,
							{
								left: 0,
								width: before,
								backgroundColor: ink,
								// A hairline in the surface colour parts it from the
								// gradient. Ink that runs to the end of the fill takes
								// the fill's rounded end instead.
								borderRightWidth: before < fill ? GAP : 0,
								borderRightColor: gap,
								borderTopRightRadius: before < fill ? 0 : radius.pill,
								borderBottomRightRadius: before < fill ? 0 : radius.pill,
							},
						]}
					/>
				) : null}
				{after >= GAP * 2 ? (
					<View
						style={[
							styles.part,
							{
								left: fill,
								width: after,
								backgroundColor: ink,
								borderLeftWidth: fill > 0 ? GAP : 0,
								borderLeftColor: gap,
							},
						]}
					/>
				) : null}
			</View>
		</View>
	);
}

const styles = StyleSheet.create({
	wrap: { alignSelf: "stretch" },
	track: { height: TRACK, borderRadius: radius.pill, overflow: "hidden" },
	fill: { height: TRACK, overflow: "hidden", borderRadius: radius.pill },
	flat: { borderTopRightRadius: 0, borderBottomRightRadius: 0 },
	part: { position: "absolute", top: 0, height: TRACK },
});
