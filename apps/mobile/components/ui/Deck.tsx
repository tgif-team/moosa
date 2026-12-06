import {
	type ReactNode,
	type RefObject,
	useLayoutEffect,
	useRef,
	useState,
} from "react";
import { StyleSheet, View } from "react-native";
import Animated, {
	Keyframe,
	ReduceMotion,
	type SharedValue,
	useAnimatedStyle,
	useSharedValue,
	withSpring,
} from "react-native-reanimated";
import { timing, useReduceMotion } from "@/lib/motion";
import { SwipeCard, type SwipeCardHandle, type SwipeSide } from "./SwipeCard";

// A stack of SwipeCards (#265). The first item is on top and takes the
// gestures; up to two more peek out underneath, smaller, and rise as the top
// one is dragged, so when it flies off the next is already in place: no
// remount, no jump. The deck owns no order: `onSwipe` tells the parent, which
// answers the item (it leaves) or moves it to the back ("later"). An item
// that comes back to the top (undo) flies in from the side it left by.

export type DeckProps<T> = {
	items: readonly T[];
	keyOf: (item: T) => string;
	renderCard: (
		item: T,
		card: { top: boolean; ref: RefObject<SwipeCardHandle | null> },
	) => ReactNode;
	onSwipe: (item: T, side: SwipeSide) => void;
	/** False: a right swipe on this item springs back (no guess to accept). */
	canRight?: (item: T) => boolean;
	onBlocked?: (item: T) => void;
	leftLabel?: (item: T) => string | undefined;
	rightLabel?: (item: T) => string | undefined;
	/** The item last thrown off, if the parent brought it back (undo). */
	returning?: { key: string; side: SwipeSide } | null;
	/** Off while the top card is being typed in. */
	enabled?: boolean;
};

/** How many cards are drawn: the top one and two under it. */
const SHOWN = 3;
/** Each card under the top: this much smaller, this far lower. */
const STEP_SCALE = 0.05;
const STEP_DROP = 10;

const settle = { dampingRatio: 0.85, duration: 380 } as const;

const ARRIVE = new Keyframe({
	0: { opacity: 0, transform: [{ scale: 0.94 }] },
	100: { opacity: 1, transform: [{ scale: 1 }], easing: timing.enter.easing },
})
	.duration(timing.enter.duration)
	.reduceMotion(ReduceMotion.Never);

export function Deck<T>({
	items,
	keyOf,
	renderCard,
	onSwipe,
	canRight,
	onBlocked,
	leftLabel,
	rightLabel,
	returning = null,
	enabled = true,
}: DeckProps<T>) {
	const progress = useSharedValue(0);
	const [height, setHeight] = useState(0);
	// Each time an item leaves the top it starts a new round, so it comes
	// back (at the back, or on an undo) as a fresh card, not one still off
	// screen.
	const rounds = useRef(new Map<string, number>());
	const slotKey = (k: string) => `${k}#${rounds.current.get(k) ?? 0}`;
	const topKey = items[0] ? slotKey(keyOf(items[0])) : null;

	// A new top card: the drag is over. Cards under it have already taken
	// their new depth from the drag (their layout effects run first).
	useLayoutEffect(() => {
		void topKey;
		progress.set(0);
	}, [topKey, progress]);

	const shown = items.slice(0, SHOWN);
	return (
		<View style={{ minHeight: height }}>
			{shown
				.map((item, index) => {
					const k = keyOf(item);
					const isReturning =
						index === 0 && returning !== null && returning.key === k;
					return (
						<Slot
							key={slotKey(k)}
							index={index}
							progress={progress}
							height={height}
							onHeight={index === 0 ? setHeight : undefined}
							enterFrom={isReturning ? returning.side : null}
						>
							{(ref) => (
								<SwipeCard
									ref={ref}
									enabled={enabled && index === 0}
									progress={index === 0 ? progress : undefined}
									canRight={canRight ? canRight(item) : true}
									onBlocked={() => onBlocked?.(item)}
									leftLabel={leftLabel?.(item)}
									rightLabel={rightLabel?.(item)}
									enterFrom={isReturning ? returning.side : null}
									onSwipe={(side) => {
										rounds.current.set(k, (rounds.current.get(k) ?? 0) + 1);
										onSwipe(item, side);
									}}
								>
									{renderCard(item, { top: index === 0, ref })}
								</SwipeCard>
							)}
						</Slot>
					);
				})
				.reverse()}
		</View>
	);
}

function Slot({
	index,
	progress,
	height,
	onHeight,
	enterFrom,
	children,
}: {
	index: number;
	progress: SharedValue<number>;
	height: number;
	onHeight?: (h: number) => void;
	enterFrom: SwipeSide | null;
	children: (ref: RefObject<SwipeCardHandle | null>) => ReactNode;
}) {
	const reduced = useReduceMotion();
	const ref = useRef<SwipeCardHandle | null>(null);
	const depth = useSharedValue(index);
	const was = useRef(index);
	// Moving up or down the stack: start from where the eye sees the card
	// (the drag already lifted it), then settle at the new depth.
	useLayoutEffect(() => {
		const from = was.current;
		was.current = index;
		if (from === index) return;
		const seen = from > 0 ? from - Math.abs(progress.get()) : 0;
		depth.set(seen);
		depth.set(reduced ? index : withSpring(index, settle));
	}, [index, depth, progress, reduced]);

	const style = useAnimatedStyle(() => {
		const d = Math.max(
			0,
			depth.get() - (index > 0 ? Math.abs(progress.get()) : 0),
		);
		return {
			opacity: d > SHOWN - 1 ? Math.max(0, SHOWN - d) : 1,
			transform: [{ translateY: d * STEP_DROP }, { scale: 1 - d * STEP_SCALE }],
		};
	});

	const top = index === 0;
	return (
		<Animated.View
			entering={top && !enterFrom ? ARRIVE : undefined}
			pointerEvents={top ? "auto" : "none"}
			accessibilityElementsHidden={!top}
			importantForAccessibility={top ? "auto" : "no-hide-descendants"}
			onLayout={
				onHeight ? (e) => onHeight(e.nativeEvent.layout.height) : undefined
			}
			style={[
				top ? styles.top : [styles.under, height > 0 && { height }],
				style,
			]}
		>
			{children(ref)}
		</Animated.View>
	);
}

const styles = StyleSheet.create({
	// Scaled from the bottom edge, so each card under peeks out below by its
	// drop, narrower on both sides.
	top: { zIndex: 2, transformOrigin: "bottom" },
	under: {
		position: "absolute",
		top: 0,
		left: 0,
		right: 0,
		overflow: "hidden",
		borderRadius: 30,
		transformOrigin: "bottom",
	},
});
