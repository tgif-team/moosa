import {
	ImageBackground,
	StyleSheet,
	View,
	type ViewProps,
} from "react-native";
import { base, colors, radius } from "@/lib/theme";

const highlight = require("../../assets/images/card-highlight.png");

export type CardProps = ViewProps & {
	variant?: "default" | "alt" | "highlight";
};

export function Card({ variant = "default", style, ...rest }: CardProps) {
	if (variant === "highlight") {
		return (
			<ImageBackground
				source={highlight}
				resizeMode="cover"
				style={[base.card, styles.clip, style]}
				imageStyle={styles.image}
				{...rest}
			/>
		);
	}
	return (
		<View
			style={[base.card, variant === "alt" && styles.alt, style]}
			{...rest}
		/>
	);
}

const styles = StyleSheet.create({
	alt: { backgroundColor: colors.surfaceAlt },
	clip: { overflow: "hidden" },
	image: { borderRadius: radius.md },
});
