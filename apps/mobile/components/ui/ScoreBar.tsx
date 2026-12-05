import { type ComponentRef, useLayoutEffect, useRef, useState } from "react";
import { Image, StyleSheet, View } from "react-native";
import Animated, {
	useAnimatedStyle,
	useDerivedValue,
} from "react-native-reanimated";
import type { Tier } from "@/lib/display";
import { useMoving } from "@/lib/motion";
import { barParts } from "@/lib/motion-math";
import { colors, radius } from "@/lib/theme";
import { brandGradient, tierGradient } from "./gradients";

const TRACK = 8;
const PILL = radius.pill;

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
	/**
	 * Move to a new `value` or `lead` instead of jumping to it: a roll, or a
	 * fade with Reduce Motion on (lib/motion). Off by default. Choose it once
	 * for a bar: switching it while the bar is on screen starts the bar again.
	 */
	animated?: boolean;
	/**
	 * With `animated`: fill up from this value (0..1) when the bar first
	 * appears, in step with a RollingNumber that counts up beside it.
	 */
	countFrom?: number;
};

// A read-only gradient bar (an indicator, not a slider: no thumb, nothing to
// drag). The violet-to-lilac gradient spans the whole track and is clipped by
// the fill, so a low score shows only the deep-violet start of it.
export function ScoreBar(props: ScoreBarProps) {
	return props.animated ? <MovingBar {...props} /> : <StillBar {...props} />;
}

function clamp(value: number) {
	return Number.isNaN(value) ? 0 : Math.min(1, Math.max(0, value));
}

function StillBar({
	value,
	tone,
	lead = 0,
	rest = false,
	onDark = false,
	accessibilityLabel,
}: ScoreBarProps) {
	const [width, setWidth] = useState(0);
	const p = barParts(width, value, lead, rest);
	const ink = onDark ? colors.onDark : colors.text;
	const gap = onDark ? colors.ink : colors.surface;

	return (
		<View
			accessible
			accessibilityRole="progressbar"
			accessibilityLabel={accessibilityLabel}
			accessibilityValue={{
				min: 0,
				max: 100,
				now: Math.round(clamp(value) * 100),
			}}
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
						{ width: p.fill },
						// Squared off where the ink of the other side takes over.
						p.rest > 0 && styles.flat,
					]}
				>
					<Image
						source={tone ? tierGradient[tone] : brandGradient}
						resizeMode="stretch"
						style={{ width, height: TRACK }}
					/>
				</View>
				{p.lead > 0 ? (
					<View
						style={[
							styles.part,
							styles.lead,
							{
								width: p.lead,
								backgroundColor: ink,
								// A hairline in the surface colour parts it from the
								// gradient. Ink that runs to the end of the fill takes
								// the fill's rounded end instead.
								borderRightWidth: p.leadGap,
								borderRightColor: gap,
							},
							p.leadGap === 0 && styles.round,
						]}
					/>
				) : null}
				{p.rest > 0 ? (
					<View
						style={[
							styles.part,
							{
								left: p.fill,
								width: p.rest,
								backgroundColor: ink,
								borderLeftWidth: p.restGap,
								borderLeftColor: gap,
							},
						]}
					/>
				) : null}
			</View>
		</View>
	);
}

// The same bar, with its parts placed on the UI thread: React renders it when
// a prop changes and never while it moves. Only the fill's clip and the two
// ink parts change width; they are small leaves inside the fixed track, so
// nothing around the bar is laid out again.
function MovingBar(props: ScoreBarProps) {
	const { value, onDark = false, accessibilityLabel } = props;
	const [width, setWidth] = useState(0);
	const wrap = useRef<ComponentRef<typeof View>>(null);
	// Measured before the first paint, so a bar that is mounted again (another
	// day in the hero) is drawn full at once and does not blink empty for a
	// frame. `onLayout` stays for a later change of width.
	useLayoutEffect(() => {
		const measured = wrap.current?.getBoundingClientRect().width;
		if (measured) setWidth(measured);
	}, []);
	return (
		<View
			ref={wrap}
			accessible
			accessibilityRole="progressbar"
			accessibilityLabel={accessibilityLabel}
			accessibilityValue={{
				min: 0,
				max: 100,
				now: Math.round(clamp(value) * 100),
			}}
			style={styles.wrap}
			onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
		>
			<View
				style={[
					styles.track,
					{ backgroundColor: onDark ? colors.onDarkTrack : colors.line },
				]}
			>
				{/* Not before the track is measured: a count-up that began at
				    no width would show up a few frames late, part-way along. */}
				{width > 0 ? <MovingParts {...props} width={width} /> : null}
			</View>
		</View>
	);
}

function MovingParts({
	value,
	tone,
	lead = 0,
	rest = false,
	onDark = false,
	countFrom,
	width,
}: ScoreBarProps & { width: number }) {
	const { value: at, fade } = useMoving(clamp(value), {
		countFrom: countFrom === undefined ? undefined : clamp(countFrom),
	});
	// The lead moves with the value, so the ink never runs ahead of the fill.
	const { value: leadAt, fade: leadFade } = useMoving(
		Number.isNaN(lead) ? 0 : lead,
	);
	const ink = onDark ? colors.onDark : colors.text;
	const gap = onDark ? colors.ink : colors.surface;

	const parts = useDerivedValue(() =>
		barParts(width, at.get(), leadAt.get(), rest),
	);
	// With Reduce Motion on, a new value or a new lead fades the whole bar in.
	const shown = useDerivedValue(() => Math.min(fade.get(), leadFade.get()));
	const fillStyle = useAnimatedStyle(() => {
		const p = parts.get();
		// Squared off where the ink of the other side takes over.
		const end = p.rest > 0 ? 0 : PILL;
		return {
			width: p.fill,
			opacity: shown.get(),
			borderTopRightRadius: end,
			borderBottomRightRadius: end,
		};
	});
	const leadStyle = useAnimatedStyle(() => {
		const p = parts.get();
		// Ink that runs to the end of the fill takes the fill's rounded end.
		const end = p.leadGap === 0 ? PILL : 0;
		return {
			width: p.lead,
			opacity: shown.get(),
			borderRightWidth: p.leadGap,
			borderTopRightRadius: end,
			borderBottomRightRadius: end,
		};
	});
	const restStyle = useAnimatedStyle(() => {
		const p = parts.get();
		return {
			left: p.fill,
			width: p.rest,
			opacity: shown.get(),
			borderLeftWidth: p.restGap,
		};
	});

	return (
		<>
			<Animated.View style={[styles.fill, fillStyle]}>
				<Image
					source={tone ? tierGradient[tone] : brandGradient}
					resizeMode="stretch"
					style={{ width, height: TRACK }}
				/>
			</Animated.View>
			<Animated.View
				style={[
					styles.part,
					styles.lead,
					{ backgroundColor: ink, borderRightColor: gap },
					leadStyle,
				]}
			/>
			<Animated.View
				style={[
					styles.part,
					{ backgroundColor: ink, borderLeftColor: gap },
					restStyle,
				]}
			/>
		</>
	);
}

const styles = StyleSheet.create({
	wrap: { alignSelf: "stretch" },
	track: { height: TRACK, borderRadius: radius.pill, overflow: "hidden" },
	fill: { height: TRACK, overflow: "hidden", borderRadius: radius.pill },
	flat: { borderTopRightRadius: 0, borderBottomRightRadius: 0 },
	part: { position: "absolute", top: 0, height: TRACK },
	lead: { left: 0 },
	round: {
		borderTopRightRadius: radius.pill,
		borderBottomRightRadius: radius.pill,
	},
});
