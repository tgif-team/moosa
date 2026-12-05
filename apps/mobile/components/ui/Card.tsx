import { Image, StyleSheet, View, type ViewProps } from "react-native";
import { base, colors, radius } from "@/lib/theme";
import { OnDark } from "./tone";

const highlight = require("../../assets/images/card-highlight.png");

export type CardProps = ViewProps & {
	variant?: "default" | "alt" | "highlight";
};

// A card is a light surface, so what is inside it draws in ink even on a
// dark glass layer.
export function Card({
	variant = "default",
	style,
	children,
	...rest
}: CardProps) {
	const inside = <OnDark.Provider value={false}>{children}</OnDark.Provider>;
	if (variant === "highlight") {
		// The picture sits behind the content, pinned to the card's edges.
		// (ImageBackground did the same and is deprecated.)
		return (
			<View
				accessibilityIgnoresInvertColors
				style={[base.card, styles.clip, style]}
				{...rest}
			>
				<Image
					source={highlight}
					resizeMode="cover"
					style={styles.image}
					accessible={false}
				/>
				{inside}
			</View>
		);
	}
	return (
		<View style={[base.card, variant === "alt" && styles.alt, style]} {...rest}>
			{inside}
		</View>
	);
}

const styles = StyleSheet.create({
	alt: { backgroundColor: colors.surfaceAlt },
	clip: { overflow: "hidden" },
	image: {
		position: "absolute",
		top: 0,
		right: 0,
		bottom: 0,
		left: 0,
		borderRadius: radius.md,
	},
});
