import { StyleSheet, View } from "react-native";
import { colors, radius, type } from "@/lib/theme";
import { Text } from "./Text";

export type BigNumberProps = {
	value: string;
	unit?: string;
	size?: "hero" | "stat";
	onDark?: boolean;
	loading?: boolean;
};

export function BigNumber({
	value,
	unit,
	size = "hero",
	onDark = false,
	loading = false,
}: BigNumberProps) {
	if (loading) {
		const h = type[size].fontSize ?? 20;
		return (
			<View
				accessibilityLabel="Loading"
				style={[
					styles.placeholder,
					{
						height: h,
						width: h * 2.2,
						backgroundColor: onDark ? colors.onDarkTrack : colors.line,
					},
				]}
			/>
		);
	}
	const unitStyle =
		size === "hero"
			? [type.heroUnit, onDark && styles.unitOnDark]
			: [{ color: onDark ? colors.onDarkFaint : colors.textFaint }];
	return (
		<Text
			variant={size}
			tone={onDark ? "onDark" : "default"}
			numberOfLines={1}
			adjustsFontSizeToFit
		>
			{value}
			{unit ? <Text style={unitStyle}>{` ${unit}`}</Text> : null}
		</Text>
	);
}

const styles = StyleSheet.create({
	placeholder: { borderRadius: radius.sm },
	unitOnDark: { color: colors.onDarkFaint },
});
