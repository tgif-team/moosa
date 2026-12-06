import {
	type ComponentRef,
	type RefObject,
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import {
	Dimensions,
	Keyboard,
	type KeyboardEvent,
	LayoutAnimation,
	type LayoutChangeEvent,
	type NativeScrollEvent,
	type NativeSyntheticEvent,
	Platform,
	type ScrollView,
} from "react-native";
import {
	ReduceMotion,
	type SharedValue,
	useSharedValue,
	withDelay,
	withTiming,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import {
	foldPlan,
	keyboardCover,
	keyboardMove,
	liftProgress,
} from "@/lib/keyboard-fold";
import { timing, useReduceMotion } from "@/lib/motion";
import { space } from "@/lib/theme";
import type { ScrollIntoView, ViewHandle } from "./ScrollContext";

const ios = Platform.OS === "ios";

// GlassSheet's keyboard (useKeyboardHeight below): moves the next layout
// change in step with the keyboard, so the panel rises with it instead of
// jumping. The onboarding frame does not use this; see useKeyboardFold.
function followKeyboard(e: KeyboardEvent) {
	if (!ios || !e.duration) return;
	LayoutAnimation.configureNext({
		duration: e.duration,
		update: {
			duration: e.duration,
			type: LayoutAnimation.Types[e.easing] ?? LayoutAnimation.Types.keyboard,
		},
	});
}

/** How far the on-screen keyboard covers the bottom of the window (0 when hidden). */
export function useKeyboardHeight() {
	const [height, setHeight] = useState(0);
	useEffect(() => {
		const show = Keyboard.addListener(
			ios ? "keyboardWillShow" : "keyboardDidShow",
			(e) => {
				const next = keyboardCover(
					Dimensions.get("window").height,
					e.endCoordinates.screenY,
				);
				setHeight((prev) => {
					if (prev !== next) followKeyboard(e);
					return next;
				});
			},
		);
		const hide = Keyboard.addListener(
			ios ? "keyboardWillHide" : "keyboardDidHide",
			(e) => {
				setHeight((prev) => {
					if (prev !== 0) followKeyboard(e);
					return 0;
				});
			},
		);
		return () => {
			show.remove();
			hide.remove();
		};
	}, []);
	return height;
}

export type KeyboardFold = {
	/** A keyboard is up: the folding parts are folded, or on their way. */
	up: boolean;
	/** UI thread: how far the frame's bottom sits above the window's bottom. */
	lift: SharedValue<number>;
	/** UI thread: the room the folding parts take, 0 folded to 1 open. */
	room: SharedValue<number>;
	/** UI thread: the folding parts' opacity. */
	shown: SharedValue<number>;
	/** Keeps the focused field in view: give it the frame's ScrollView. */
	scroller: Scroller;
};

// The keyboard of the onboarding frame (StepScreen, AuthFrame): while it is
// up, the question, the progress, the notice and the second button fold
// away and the footer keeps only the primary, right above the keyboard.
//
// One animation system drives the whole frame: Reanimated. On the new
// architecture React Native's LayoutAnimation animates every change in the
// next commit, props included, and plays the keyboard's curve as a straight
// line; Reanimated keeps what it animates in its own registry and re-applies
// it on every commit. Used together on these views they fight: a commit that
// LayoutAnimation replays would set back an opacity Reanimated is fading.
// So three shared values move everything on the UI thread, never React:
// - lift: the frame's bottom padding, on the keyboard's own curve, so the
//   footer rides on the keyboard.
// - room: how much height the folding parts keep (see Fold). They stay
//   mounted; their room closes or opens with the keyboard and clips them, so
//   the answers below slide only as far as the room has closed, the title
//   can never be drawn over them, and the dots move with the button.
// - shown: the folding parts' opacity. Up: out fast as the room closes.
//   Down: they fade in as the room opens, done when the keyboard lands.
// The fold runs only when the keyboard comes or goes: a height change while
// it is up (the QuickType bar, another field's keyboard) only moves the lift,
// and the same keyboard again (focus moving between fields) does nothing.
// The numbers and the rules are in lib/keyboard-fold.ts, with tests.
export function useKeyboardFold(): KeyboardFold {
	const reduceMotion = useReduceMotion();
	// The listeners are set up once; they read this when the keyboard moves.
	const reduced = useRef(reduceMotion);
	reduced.current = reduceMotion;
	const [height, setHeight] = useState(0);
	// The height last acted on: two events can arrive before React renders.
	const last = useRef(0);
	// While the frame's bottom is on its way: the scroller waits for it.
	const moving = useRef(false);
	const lift = useSharedValue(0);
	const room = useSharedValue(1);
	const shown = useSharedValue(1);
	const scroller = useFieldScroller(height, moving);
	const { revealFocused } = scroller;

	useEffect(() => {
		// The frame's bottom has landed: show the focused field, now that the
		// space above the keyboard has its final size.
		const landed = () => {
			moving.current = false;
			revealFocused();
		};
		const move = (next: number, duration: number) => {
			const kind = keyboardMove(last.current, next);
			if (kind === "none") return;
			last.current = next;
			const plan = foldPlan(kind, duration, { reduced: reduced.current });
			if (plan.lift.duration > 0) {
				const { curve } = plan.lift;
				const slide = {
					duration: plan.lift.duration,
					easing: (x: number) => {
						"worklet";
						return liftProgress(curve, x);
					},
					reduceMotion: ReduceMotion.Never,
				};
				moving.current = true;
				lift.set(
					withTiming(next, slide, (done) => {
						if (done) scheduleOnRN(landed);
					}),
				);
				if (plan.room !== null) room.set(withTiming(plan.room, slide));
			} else {
				moving.current = false;
				lift.set(next);
				if (plan.room !== null) room.set(plan.room);
			}
			if (plan.fade) {
				const { to, duration: over, delay } = plan.fade;
				if (over === 0) shown.set(to);
				else {
					const fade = withTiming(to, { ...timing.fade, duration: over });
					shown.set(
						delay > 0 ? withDelay(delay, fade, ReduceMotion.Never) : fade,
					);
				}
			}
			setHeight(next);
		};
		const show = Keyboard.addListener(
			ios ? "keyboardWillShow" : "keyboardDidShow",
			(e) =>
				move(
					keyboardCover(
						Dimensions.get("window").height,
						e.endCoordinates.screenY,
					),
					// Android tells once the keyboard is already up: nothing to follow.
					ios ? e.duration : 0,
				),
		);
		const hide = Keyboard.addListener(
			ios ? "keyboardWillHide" : "keyboardDidHide",
			(e) => move(0, ios ? e.duration : 0),
		);
		return () => {
			show.remove();
			hide.remove();
		};
	}, [lift, room, shown, revealFocused]);

	return { up: height > 0, lift, room, shown, scroller };
}

type Scroller = {
	ref: RefObject<ComponentRef<typeof ScrollView> | null>;
	/** Spread on the ScrollView. */
	props: {
		onLayout: (e: LayoutChangeEvent) => void;
		onScroll: (e: NativeSyntheticEvent<NativeScrollEvent>) => void;
		onContentSizeChange: () => void;
		scrollEventThrottle: number;
	};
	scrollIntoView: ScrollIntoView;
	/** Shows the focused field, if the keyboard is up. */
	revealFocused: () => void;
};

// Keeps a focused field (label included) fully inside the visible part of a
// scroll view. It scrolls as little as needed, once the keyboard has settled,
// and again whenever a multi-line field grows. With `moving` (the onboarding
// frame, whose size changes every frame while the keyboard moves) it waits
// until the move is over: the frame calls `revealFocused` when it lands.
export function useFieldScroller(
	keyboardHeight: number,
	moving?: RefObject<boolean>,
): Scroller {
	const ref = useRef<ComponentRef<typeof ScrollView>>(null);
	const viewport = useRef(0);
	const offset = useRef(0);
	const target = useRef<{
		input: RefObject<ViewHandle | null>;
		below: number;
	} | null>(null);
	const open = useRef(keyboardHeight > 0);
	open.current = keyboardHeight > 0;
	const waiting = useCallback(() => moving?.current === true, [moving]);

	const reveal = useCallback(
		({
			input,
			below,
		}: {
			input: RefObject<ViewHandle | null>;
			below: number;
		}) => {
			const inner = ref.current?.getInnerViewRef();
			if (!inner || !input.current) return;
			input.current.measureLayout(
				inner,
				(_x, y, _w, h) => {
					const top = y - space.md;
					const bottom = y + h + below + space.md;
					const seen = viewport.current;
					let to: number | null = null;
					if (top < offset.current || bottom - top > seen) to = top;
					else if (bottom > offset.current + seen) to = bottom - seen;
					if (to !== null) {
						ref.current?.scrollTo({ y: Math.max(0, to), animated: true });
					}
				},
				() => {},
			);
		},
		[],
	);

	// The keyboard is fully up and the layout has its final size: reveal now.
	useEffect(() => {
		const sub = Keyboard.addListener("keyboardDidShow", () => {
			if (target.current && !waiting()) reveal(target.current);
		});
		const hide = Keyboard.addListener("keyboardDidHide", () => {
			target.current = null;
		});
		return () => {
			sub.remove();
			hide.remove();
		};
	}, [reveal, waiting]);

	const scrollIntoView = useCallback<ScrollIntoView>(
		(input, below = 0) => {
			const field = { input, below };
			target.current = field;
			if (open.current && !waiting()) {
				requestAnimationFrame(() => reveal(field));
			}
		},
		[reveal, waiting],
	);

	const revealFocused = useCallback(() => {
		const field = target.current;
		if (open.current && field) requestAnimationFrame(() => reveal(field));
	}, [reveal]);

	const props = useMemo(
		() => ({
			onLayout: (e: LayoutChangeEvent) => {
				const { height } = e.nativeEvent.layout;
				const shrank = height < viewport.current;
				viewport.current = height;
				// The keyboard event can arrive before the new size does (a quick or
				// instant keyboard): check the focused field again once it lands.
				const field = target.current;
				if (shrank && open.current && field && !waiting()) {
					requestAnimationFrame(() => reveal(field));
				}
			},
			onScroll: (e: NativeSyntheticEvent<NativeScrollEvent>) => {
				offset.current = e.nativeEvent.contentOffset.y;
			},
			// New content can land after the reveal (a field mounted focused under
			// a follow-up question while the keyboard is up): the scroll was cut
			// short by the old, shorter content, so reveal the field again.
			onContentSizeChange: () => {
				const field = target.current;
				if (open.current && field && !waiting()) {
					requestAnimationFrame(() => reveal(field));
				}
			},
			scrollEventThrottle: 16,
		}),
		[reveal, waiting],
	);

	return { ref, props, scrollIntoView, revealFocused };
}
