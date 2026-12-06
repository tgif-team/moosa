// Category colours and icons (#267, D12, docs/DESIGN.md "Categories"). Twelve
// soft, distinct hues at about the same lightness, so no category shouts;
// used only for category icons and tiles. Everything else stays violet.
import type { IconName } from "@/components/ui/Icon";

type Look = { color: string; icon: IconName };

const LOOKS: Record<string, Look> = {
	groceries: { color: "#2E9E6E", icon: "cart.fill" },
	restaurant: { color: "#E0644F", icon: "fork.knife" },
	fast_food: { color: "#E5862D", icon: "takeoutbag.and.cup.and.straw.fill" },
	delivery: { color: "#D64B8C", icon: "bicycle" },
	coffee: { color: "#A0704A", icon: "cup.and.saucer.fill" },
	canteen: { color: "#C2962A", icon: "fork.knife.circle.fill" },
	bars: { color: "#8B5CD6", icon: "wineglass.fill" },
	transport: { color: "#2B8FD0", icon: "tram.fill" },
	shopping: { color: "#4A63DB", icon: "bag.fill" },
	entertainment: { color: "#B04FC4", icon: "ticket.fill" },
	fitness: { color: "#1F9C96", icon: "figure.run" },
	health: { color: "#DB4F63", icon: "cross.case.fill" },
	subscription: { color: "#6E5BFF", icon: "repeat" },
	rent: { color: "#6F6A8C", icon: "house.fill" },
	utilities: { color: "#6F6A8C", icon: "bolt.fill" },
	phone: { color: "#6F6A8C", icon: "iphone" },
	insurance: { color: "#6F6A8C", icon: "shield.fill" },
	saved: { color: "#3F9A52", icon: "leaf.fill" },
	transfer: { color: "#8A86A0", icon: "arrow.left.arrow.right" },
};

const OTHER: Look = { color: "#8A86A0", icon: "square.grid.2x2.fill" };
const MONEY_IN: Look = { color: "#2E9E6E", icon: "arrow.down.left" };

export function categoryLook(
	category: string | null,
	kind: "in" | "out" = "out",
): Look {
	if (kind === "in") return MONEY_IN;
	return (category && LOOKS[category]) || OTHER;
}

/** A soft wash of a category's colour, for a tile behind its icon. */
export const wash = (hex: string, opacity = 0.14) => {
	const n = Number.parseInt(hex.slice(1), 16);
	return `rgba(${n >> 16}, ${(n >> 8) & 255}, ${n & 255}, ${opacity})`;
};

/** Money in, in the feed: a calm green, 4.6:1 on white. */
export const IN_GREEN = "#1F8A5B";
