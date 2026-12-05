import { type ReactNode, useEffect, useRef, useState } from "react";
import type { LayoutChangeEvent } from "react-native";
import Animated, {
	useAnimatedStyle,
	useSharedValue,
	withTiming,
} from "react-native-reanimated";
import { ENTER_RISE, timing, useReduceMotion } from "@/lib/motion";
import { unfoldFrame } from "@/lib/motion-math";

type Props = {
	open: boolean;
	gap: number;
	onClosed?: () => void;
	children: ReactNode;
};

export function Unfold({ open, gap, onClosed, children }: Props) {
	const reduced = useReduceMotion();
	const at = useSharedValue(0);
	const full = useSharedValue(0);
	const rise = useSharedValue(ENTER_RISE);
	const [measured, setMeasured] = useState(false);
	const [moving, setMoving] = useState(true);
	const closed = useRef(onClosed);
	closed.current = onClosed;

	const style = useAnimatedStyle(() => {
		const f = unfoldFrame(at.get(), full.get(), gap, rise.get(), reduced);
		return {
			opacity: f.opacity,
			height: f.height,
			marginBottom: f.marginBottom,
			transform: [{ translateY: f.translateY }],
		};
	});

	useEffect(() => {
		if (open && !measured) return;
		const config = open
			? reduced
				? timing.fade
				: timing.enter
			: reduced
				? timing.fade
				: timing.leave;
		rise.set(open ? ENTER_RISE : 0);
		setMoving(true);
		at.set(withTiming(open ? 1 : 0, config));
		const done = setTimeout(() => {
			if (open) setMoving(false);
			else closed.current?.();
		}, config.duration);
		return () => clearTimeout(done);
	}, [open, measured, reduced, at, rise]);

	const onLayout = (e: LayoutChangeEvent) => {
		full.set(e.nativeEvent.layout.height);
		setMeasured(true);
	};

	return (
		<Animated.View style={moving ? [style, { overflow: "hidden" }] : undefined}>
			<Animated.View onLayout={onLayout}>{children}</Animated.View>
		</Animated.View>
	);
}
