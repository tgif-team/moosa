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
import { space } from "@/lib/theme";
import type { ScrollIntoView, ViewHandle } from "./ScrollContext";

const ios = Platform.OS === "ios";

// Moves the next layout change in step with the keyboard, so the hero
// collapsing and the footer rising slide together with it instead of jumping.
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
				const covered = Math.max(
					0,
					Dimensions.get("window").height - e.endCoordinates.screenY,
				);
				// A hardware keyboard only shows the small shortcut bar: not worth a layout change.
				const next = covered > 80 ? covered : 0;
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
};

// Keeps a focused field (label included) fully inside the visible part of a
// scroll view. It scrolls as little as needed, once the keyboard has settled,
// and again whenever a multi-line field grows.
export function useFieldScroller(keyboardHeight: number): Scroller {
	const ref = useRef<ComponentRef<typeof ScrollView>>(null);
	const viewport = useRef(0);
	const offset = useRef(0);
	const target = useRef<{
		input: RefObject<ViewHandle | null>;
		below: number;
	} | null>(null);
	const open = useRef(keyboardHeight > 0);
	open.current = keyboardHeight > 0;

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
			if (target.current) reveal(target.current);
		});
		const hide = Keyboard.addListener("keyboardDidHide", () => {
			target.current = null;
		});
		return () => {
			sub.remove();
			hide.remove();
		};
	}, [reveal]);

	const scrollIntoView = useCallback<ScrollIntoView>(
		(input, below = 0) => {
			const field = { input, below };
			target.current = field;
			if (open.current) requestAnimationFrame(() => reveal(field));
		},
		[reveal],
	);

	const props = useMemo(
		() => ({
			onLayout: (e: LayoutChangeEvent) => {
				const { height } = e.nativeEvent.layout;
				const shrank = height < viewport.current;
				viewport.current = height;
				// The keyboard event can arrive before the new size does (a quick or
				// instant keyboard): check the focused field again once it lands.
				const field = target.current;
				if (shrank && open.current && field) {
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
				if (open.current && field) requestAnimationFrame(() => reveal(field));
			},
			scrollEventThrottle: 16,
		}),
		[reveal],
	);

	return { ref, props, scrollIntoView };
}
