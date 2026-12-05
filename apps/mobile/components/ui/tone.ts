import { createContext, useContext } from "react";

// True inside a dark glass layer: rows, sections and states there draw in
// white on translucent white instead of ink on solid white.
export const OnDark = createContext(false);

export function useOnDark() {
	return useContext(OnDark);
}
