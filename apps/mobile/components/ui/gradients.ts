import type { ImageSourcePropType } from "react-native";
import type { Tier } from "@/lib/display";

// Baked horizontal gradients (assets/source/bar-*.svg, rendered by render.sh).
// Each tier has its own base colours in the violet family; white text passes
// WCAG AA on every stop.
export const brandGradient: ImageSourcePropType = require("../../assets/images/bar-gradient.png");

export const tierGradient: Record<Tier, ImageSourcePropType> = {
	good: require("../../assets/images/bar-good.png"),
	okay: require("../../assets/images/bar-okay.png"),
	low: require("../../assets/images/bar-low.png"),
};
