import { useState } from "react";
import { Image, StyleSheet, View } from "react-native";
import { brandGradient } from "@/components/ui/gradients";
import { segmentLayout } from "@/lib/patterns";
import { colors, radius, space } from "@/lib/theme";

const TRACK = 8;

// The count as occasions (#96): one segment per day of the situation, filled
// where the spending happened, so "5 of 6" reads literally. One brand
// gradient runs across the whole bar and each filled segment shows its own
// slice of it, as ScoreBar's fill does. Decorative: the view around it
// speaks the count as a sentence.
export function OccasionBar({
	filled,
	onDark = false,
}: {
	/** One entry per occasion, true where it happened (`occasions()`). */
	filled: boolean[];
	onDark?: boolean;
}) {
	const [width, setWidth] = useState(0);
	const parts = segmentLayout(width, filled.length, space.xs);
	const empty = onDark ? colors.onDarkTrack : colors.line;
	return (
		<View
			style={styles.track}
			onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
		>
			{parts.map((part, i) => (
				<View
					// biome-ignore lint/suspicious/noArrayIndexKey: segments are positions, never reordered
					key={i}
					style={[
						styles.segment,
						{ left: part.left, width: part.width },
						!filled[i] && { backgroundColor: empty },
					]}
				>
					{filled[i] ? (
						<Image
							source={brandGradient}
							resizeMode="stretch"
							style={{ width, height: TRACK, marginLeft: -part.left }}
						/>
					) : null}
				</View>
			))}
		</View>
	);
}

const styles = StyleSheet.create({
	track: { alignSelf: "stretch", height: TRACK },
	segment: {
		position: "absolute",
		top: 0,
		height: TRACK,
		borderRadius: radius.pill,
		overflow: "hidden",
	},
});
