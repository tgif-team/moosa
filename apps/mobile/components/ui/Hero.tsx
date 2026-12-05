import type { ReactNode } from "react";
import { Image, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { alpha, colors, HERO_HEIGHT, radius, space } from "@/lib/theme";

const grain = require("../../assets/images/grain.png");

// How a glow fades from its centre to its edge: fast at first, then a long
// soft tail, so no ring shows where it ends.
const FALLOFF = [
	[0, 1],
	[15, 0.86],
	[30, 0.67],
	[45, 0.47],
	[60, 0.29],
	[75, 0.14],
	[90, 0.04],
	[100, 0],
] as const;

function glow(color: string, strength: number, shape: string): string {
	const stops = FALLOFF.map(
		([at, share]) => `${alpha(color, strength * share)} ${at}%`,
	);
	return `radial-gradient(${shape}, ${stops.join(", ")})`;
}

// The night sky, drawn rather than baked: sizes and positions are shares of
// the hero, so it keeps its shape at any height. The glows overlap, so there
// is no dark seam between them, and each fades out before the top edge, which
// stays ink and meets the ink shown above it on pull to refresh.
const NIGHT = [
	glow(colors.lilac, 0.18, "ellipse 46% 24% at 16% 42%"),
	glow(colors.violet, 0.85, "ellipse 95% 52% at 20% 44%"),
	glow(colors.peach, 0.3, "ellipse 50% 28% at 98% 24%"),
	glow(colors.indigo, 0.7, "ellipse 90% 50% at 88% 84%"),
	`linear-gradient(180deg, ${colors.ink} 0%, ${colors.night} 100%)`,
].join(", ");

export function Hero({
	children,
	height = HERO_HEIGHT,
}: {
	children: ReactNode;
	height?: number;
}) {
	const insets = useSafeAreaInsets();
	return (
		<View
			style={[
				styles.hero,
				{ minHeight: height + insets.top, paddingTop: insets.top + space.md },
			]}
		>
			{/* Film grain: a small tile that repeats, so it is never stretched.
			    The wrapper is pinned to the hero's four edges. A percentage size on
			    the image itself would be measured inside the hero's padding and
			    stop short of the right and bottom edges. */}
			<View
				pointerEvents="none"
				style={styles.grainLayer}
				accessible={false}
				importantForAccessibility="no-hide-descendants"
			>
				<Image source={grain} resizeMode="repeat" style={styles.grain} />
			</View>
			{children}
		</View>
	);
}

const styles = StyleSheet.create({
	hero: {
		paddingHorizontal: space.screen,
		paddingBottom: space.xxl,
		borderBottomLeftRadius: radius.lg,
		borderBottomRightRadius: radius.lg,
		overflow: "hidden",
		backgroundColor: colors.ink,
		backgroundImage: NIGHT,
	},
	grainLayer: {
		position: "absolute",
		top: 0,
		right: 0,
		bottom: 0,
		left: 0,
		opacity: 0.55,
	},
	// The layer has no padding, so 100% here is the whole hero.
	grain: { width: "100%", height: "100%" },
});
