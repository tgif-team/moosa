import type { ReactNode } from "react";
import { ImageBackground, StyleSheet } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { HERO_HEIGHT, radius, space } from "@/lib/theme";

const night = require("../../assets/images/hero-night.png");

export function Hero({
	children,
	height = HERO_HEIGHT,
}: {
	children: ReactNode;
	height?: number;
}) {
	const insets = useSafeAreaInsets();
	return (
		<ImageBackground
			source={night}
			resizeMode="cover"
			style={[
				styles.hero,
				{ minHeight: height + insets.top, paddingTop: insets.top + space.md },
			]}
			imageStyle={styles.image}
		>
			{children}
		</ImageBackground>
	);
}

const styles = StyleSheet.create({
	hero: {
		paddingHorizontal: space.screen,
		paddingBottom: space.xxl,
		borderBottomLeftRadius: radius.lg,
		borderBottomRightRadius: radius.lg,
		overflow: "hidden",
	},
	image: {
		borderBottomLeftRadius: radius.lg,
		borderBottomRightRadius: radius.lg,
	},
});
