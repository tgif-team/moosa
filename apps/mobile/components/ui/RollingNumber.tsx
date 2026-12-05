import { StyleSheet, TextInput, type TextInputProps, View } from "react-native";
import Animated, {
	useAnimatedProps,
	useAnimatedStyle,
} from "react-native-reanimated";
import { useMoving } from "@/lib/motion";
import { fewerDigits, rollText } from "@/lib/motion-math";
import { colors, type } from "@/lib/theme";
import { Text } from "./Text";

const Digits = Animated.createAnimatedComponent(TextInput);
// BigNumber shrinks to fit; a text input cannot. So the phone's text size
// setting enlarges this number only this far, which keeps "100 /100" on one
// line beside a tag.
const MAX_SCALE = 1.25;

export type RollingNumberProps = {
	/** A whole number, such as a score. */
	value: number;
	unit?: string;
	onDark?: boolean;
	/**
	 * Count up from this number when it first appears. Without it the number
	 * is simply there, and only later changes move.
	 */
	countFrom?: number;
};

// The hero size of BigNumber for a number that moves (#104): it counts up
// when it first appears and rolls to each new value, on the UI thread. With
// Reduce Motion on, a new value fades in.
//
// Two layers. The line is laid out by ordinary text holding the final value,
// with its digits transparent, so the unit sits where it will end up and
// nothing shifts while the digits tick. The digits themselves are drawn over
// it by a read-only text input, the one kind of text whose content can change
// without a React render.
export function RollingNumber({
	value,
	unit,
	onDark = false,
	countFrom,
}: RollingNumberProps) {
	const to = Math.round(value);
	const { value: at, fade } = useMoving(to, {
		countFrom,
		fadeWhen: fewerDigits,
	});
	const digits = useAnimatedProps(() => {
		const text = rollText(at.get());
		// `text` is the native prop behind `value`; React Native does not type it.
		return { text, defaultValue: text } as Partial<TextInputProps>;
	});
	const shown = useAnimatedStyle(() => ({ opacity: fade.get() }));

	return (
		<View
			accessible
			accessibilityRole="text"
			accessibilityLabel={unit ? `${to} ${unit}` : String(to)}
		>
			<Text
				variant="hero"
				numberOfLines={1}
				maxFontSizeMultiplier={MAX_SCALE}
				style={styles.room}
			>
				{to}
				{unit ? (
					<Text
						maxFontSizeMultiplier={MAX_SCALE}
						style={[type.heroUnit, onDark && styles.unitOnDark]}
					>
						{` ${unit}`}
					</Text>
				) : null}
			</Text>
			<Digits
				animatedProps={digits}
				maxFontSizeMultiplier={MAX_SCALE}
				editable={false}
				scrollEnabled={false}
				pointerEvents="none"
				accessible={false}
				importantForAccessibility="no"
				underlineColorAndroid="transparent"
				style={[
					type.hero,
					styles.digits,
					{ color: onDark ? colors.onDark : colors.text },
					shown,
				]}
			/>
		</View>
	);
}

const styles = StyleSheet.create({
	// Holds the line's width and height; only its unit is seen.
	room: { color: "transparent" },
	unitOnDark: { color: colors.onDarkFaint },
	// Fills the line exactly, with none of a text field's own padding, so the
	// digits sit on the unit's baseline.
	digits: {
		position: "absolute",
		top: 0,
		right: 0,
		bottom: 0,
		left: 0,
		padding: 0,
		margin: 0,
		textAlign: "left",
		textAlignVertical: "center",
	},
});
