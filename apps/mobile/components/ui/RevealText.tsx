import { memo, useRef } from "react";
import { StyleSheet, View } from "react-native";
import Animated, { Easing, Keyframe } from "react-native-reanimated";
import { useReduceMotion } from "@/lib/motion";
import { Text, type TextTone } from "./Text";

const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);
const WORD_MS = 320;
const STEP_MS = 35;
const SPREAD_MS = 700;

const rise = (delay: number) =>
	new Keyframe({
		0: { opacity: 0, transform: [{ translateY: 6 }] },
		100: { opacity: 1, transform: [{ translateY: 0 }], easing: EASE_OUT },
	})
		.duration(WORD_MS)
		.delay(delay);

export const MESSAGE_IN = new Keyframe({
	0: { opacity: 0, transform: [{ translateY: 10 }] },
	100: { opacity: 1, transform: [{ translateY: 0 }], easing: EASE_OUT },
}).duration(260);

export function useFreshAfter(lastSeq: number | undefined): number {
	const first = useRef<number | undefined>(undefined);
	if (first.current === undefined && lastSeq !== undefined)
		first.current = lastSeq;
	return first.current ?? Number.POSITIVE_INFINITY;
}

export const RevealText = memo(function RevealText({
	text,
	reveal,
	tone,
}: {
	text: string;
	reveal: boolean;
	tone?: TextTone;
}) {
	const reduced = useReduceMotion();
	if (!reveal || reduced)
		return (
			<Text variant="body" tone={tone}>
				{text}
			</Text>
		);
	const lines = text.split("\n").map((l) => l.split(" "));
	const step = Math.min(STEP_MS, SPREAD_MS / lines.flat().length);
	let n = 0;
	return (
		<View accessible accessibilityLabel={text}>
			<Text variant="body" tone={tone} style={styles.sizer}>
				{text}
			</Text>
			<View style={styles.words}>
				{lines.map((words, li) => (
					// biome-ignore lint/suspicious/noArrayIndexKey: lines of a fixed message never reorder
					<View key={li} style={styles.line}>
						{words.map((w, wi) => (
							<Animated.View
								// biome-ignore lint/suspicious/noArrayIndexKey: words of a fixed message never reorder
								key={wi}
								entering={rise(n++ * step)}
							>
								<Text variant="body" tone={tone}>
									{wi < words.length - 1 ? `${w} ` : w || " "}
								</Text>
							</Animated.View>
						))}
					</View>
				))}
			</View>
		</View>
	);
});

const styles = StyleSheet.create({
	sizer: { opacity: 0 },
	words: { position: "absolute", top: 0, left: 0, right: -4 },
	line: { flexDirection: "row", flexWrap: "wrap" },
});
