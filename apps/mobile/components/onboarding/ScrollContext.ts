import {
	type ComponentRef,
	createContext,
	type RefObject,
	useContext,
} from "react";
import type { View } from "react-native";

export type ViewHandle = ComponentRef<typeof View>;

/** Lets a focused field ask its step screen to scroll it into view. */
export type ScrollIntoView = (input: RefObject<ViewHandle | null>) => void;

export const ScrollIntoViewContext = createContext<ScrollIntoView | null>(null);

export const useScrollIntoView = () => useContext(ScrollIntoViewContext);
