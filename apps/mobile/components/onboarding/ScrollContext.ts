import {
	type ComponentRef,
	createContext,
	type RefObject,
	useContext,
} from "react";
import type { View } from "react-native";

export type ViewHandle = ComponentRef<typeof View>;

/**
 * Lets a focused field ask its step screen to scroll it into view, plus
 * `below` points under it (e.g. the button that belongs to the field).
 */
export type ScrollIntoView = (
	input: RefObject<ViewHandle | null>,
	below?: number,
) => void;

export const ScrollIntoViewContext = createContext<ScrollIntoView | null>(null);

export const useScrollIntoView = () => useContext(ScrollIntoViewContext);
