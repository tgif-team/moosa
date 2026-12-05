import {
	createContext,
	type ReactNode,
	useContext,
	useMemo,
	useState,
} from "react";
import { Animated, Image, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { alpha, colors, HERO_HEIGHT, radius, space } from "@/lib/theme";
import { tilt, useTiltWhileFocused } from "@/lib/tilt";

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
// the hero, so it keeps its shape at any height. Each glow is its own layer,
// and the layers slide over each other as the phone tilts, so the gradient is
// never a still picture. The glows overlap, so there is no dark seam between
// them. A short fade to ink over the top keeps that edge ink wherever the
// glows are, so it meets the ink shown above it on pull to refresh.
//
// Strengths are capped by contrast, not taste. Measured over the whole hero at
// every tilt and scroll position, white text is never below 5.6:1, muted
// never below 4.5:1 and faint (large units only) never below 3.1:1. Raising
// violet, lilac or peach means measuring again: tilt and scroll can put any
// glow under any text.
const GLOWS = [
	// Bottom layer first. `drift` is how far, and which way, a layer travels:
	// the far glows move against the near ones, which reads as depth.
	{
		color: colors.indigo,
		strength: 0.85,
		w: 80,
		h: 46,
		x: 88,
		y: 84,
		drift: -0.6,
	},
	{
		color: colors.peach,
		strength: 0.34,
		w: 44,
		h: 26,
		x: 98,
		y: 24,
		drift: -1,
	},
	{
		color: colors.violet,
		strength: 0.65,
		w: 80,
		h: 46,
		x: 20,
		y: 44,
		drift: 0.75,
	},
	{ color: colors.lilac, strength: 0.08, w: 40, h: 22, x: 16, y: 42, drift: 1 },
] as const;

// How far a layer with drift 1 travels, as a share of the hero: at full tilt,
// and once the hero has been scrolled away by its own height. A glow has to
// cross about a quarter of the hero before the eye reads it as the light
// moving: a few points of travel on a glow this soft changes a pixel by a
// percent or two, which nobody sees.
const TILT = { x: 0.24, y: 0.22 };
const SCROLL = { x: 0.16, y: 0.3 };

// Each layer is larger than the hero by this share on every side, so sliding
// it never brings its own edge into view. It has to stay above the largest
// travel (TILT plus SCROLL, times the largest drift).
const SPILL = 54;
const span = 100 + SPILL * 2;
/** A share of the hero as a share of the larger layer. */
const size = (share: number) => Math.round((share / span) * 1000) / 10;
const place = (share: number) => size(share + SPILL);

const IMAGES = GLOWS.map((g) =>
	glow(
		g.color,
		g.strength,
		`ellipse ${size(g.w)}% ${size(g.h)}% at ${place(g.x)}% ${place(g.y)}%`,
	),
);

/**
 * How far the screen under a hero has been scrolled, in points. `Screen`
 * provides it; a hero outside one follows the tilt only.
 */
export const HeroScroll = createContext<Animated.Value | null>(null);

/**
 * Each glow's slide for a hero of this size. The phone's tilt and the scroll
 * position add up, and both run on the native side.
 */
function slides(width: number, height: number, scroll: Animated.Value | null) {
	return GLOWS.map((g) => {
		const part = (
			axis: "x" | "y",
			length: number,
		): Animated.AnimatedInterpolation<number> | Animated.AnimatedAddition => {
			const reach = length * TILT[axis] * g.drift;
			const tilted = tilt[axis].interpolate({
				inputRange: [-1, 1],
				outputRange: [-reach, reach],
			});
			// Not before the hero is measured: the range would be empty.
			if (!scroll || height <= 0) return tilted;
			const far = length * SCROLL[axis] * g.drift;
			return Animated.add(
				tilted,
				// Scrolling down by the hero's height is the whole way. Pulling
				// down (pull to refresh) runs it backwards.
				scroll.interpolate({
					inputRange: [-height, 0, height],
					outputRange: [-far, 0, far],
					extrapolate: "clamp",
				}),
			);
		};
		return [
			{ translateX: part("x", width) },
			{ translateY: part("y", height) },
		];
	});
}

const BASE = `linear-gradient(180deg, ${colors.ink} 0%, ${colors.night} 100%)`;
const TOP_FADE = `linear-gradient(180deg, ${colors.ink} 0%, ${alpha(colors.ink, 0)} 100%)`;

export function Hero({
	children,
	height = HERO_HEIGHT,
}: {
	children: ReactNode;
	height?: number;
}) {
	const insets = useSafeAreaInsets();
	useTiltWhileFocused();
	// Travel is a share of the hero, so it is measured first. Until then the
	// glows sit still in their resting place.
	const [box, setBox] = useState({ width: 0, height: 0 });
	const scroll = useContext(HeroScroll);
	const transforms = useMemo(
		() => slides(box.width, box.height, scroll),
		[box, scroll],
	);
	return (
		<View
			onLayout={(e) => {
				const { width, height } = e.nativeEvent.layout;
				if (width !== box.width || height !== box.height)
					setBox({ width, height });
			}}
			style={[
				styles.hero,
				{ minHeight: height + insets.top, paddingTop: insets.top + space.md },
			]}
		>
			{/* The glows. The wrapper is pinned to the hero's four edges for the
			    same reason as the grain's below. */}
			<View
				pointerEvents="none"
				style={styles.pinned}
				accessible={false}
				importantForAccessibility="no-hide-descendants"
			>
				{GLOWS.map((g, i) => (
					<Animated.View
						key={g.color}
						style={[
							styles.glow,
							{ backgroundImage: IMAGES[i], transform: transforms[i] },
						]}
					/>
				))}
				<View style={styles.topFade} />
			</View>
			{/* Film grain: a small tile that repeats, so it is never stretched.
			    The wrapper is pinned to the hero's four edges. A percentage size on
			    the image itself would be measured inside the hero's padding and
			    stop short of the right and bottom edges. */}
			<View
				pointerEvents="none"
				style={[styles.pinned, styles.grainLayer]}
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
		backgroundImage: BASE,
	},
	pinned: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0 },
	glow: {
		position: "absolute",
		top: `-${SPILL}%`,
		left: `-${SPILL}%`,
		width: `${span}%`,
		height: `${span}%`,
	},
	topFade: {
		position: "absolute",
		top: 0,
		left: 0,
		right: 0,
		height: "16%",
		backgroundImage: TOP_FADE,
	},
	grainLayer: { opacity: 0.55 },
	// The layer has no padding, so 100% here is the whole hero.
	grain: { width: "100%", height: "100%" },
});
