import { alpha, colors } from "@/lib/theme";

// The colours of the glass layers (GlassSheet). Kept apart from the layer's
// motion and layout so the look can change on its own.
//
// The glass takes the Today hero's palette: a near-black ink and night base
// with the hero's blue indigo glowing in from the top, and the faintest warm
// peach in the top right corner. No violet: violet and indigo together read
// as purple, so the glass keeps to indigo and violet stays off it. A few
// small things on it carry the highlight card's colours instead (SPARK).
//
// Opacity is set by contrast, not taste. Measured with a white screen behind
// and the blur ignored (the worst case: the dark blur only helps), at every
// point of the layer: white text never drops below 9.2:1, muted below 7.1:1
// and faint below 4.4:1. Inside a Group or chip (12% white on top) white
// stays above 6.6:1 and muted above 5.3:1. Raising the glow or lowering the
// base means measuring again.

// How a glow fades from its centre to its edge: fast at first, then a long
// soft tail, so no ring shows where it ends. The same curve as the hero's.
const FALLOFF = [
	[0, 1],
	[15, 0.86],
	[30, 0.67],
	[45, 0.47],
	[60, 0.29],
	[75, 0.14],
	[90, 0.04],
	[100, 0],
] as const;

/** A soft radial glow of `color`, as strong as `strength` at its centre. */
export function glow(color: string, strength: number, shape: string): string {
	const stops = FALLOFF.map(
		([at, share]) => `${alpha(color, strength * share)} ${at}%`,
	);
	return `radial-gradient(${shape}, ${stops.join(", ")})`;
}

// Layers are listed top first, as in CSS: the glows sit over the base.

// The full layer: the indigo glow spreads across the top third, over night
// settling into ink, so the screen behind still shows through faintly.
export const DARK_GLASS = [
	glow(colors.peach, 0.06, "ellipse 60% 18% at 100% 0%"),
	glow(colors.indigo, 0.5, "ellipse 110% 38% at 70% 0%"),
	`linear-gradient(180deg, ${alpha(colors.night, 0.9)} 0%, ${alpha(colors.ink, 0.94)} 50%, ${alpha(colors.ink, 0.96)} 100%)`,
].join(", ");

// The panel: the same glass, its glow drawn taller because the panel is
// shorter, so the two read as one material.
export const PANEL_GLASS = [
	glow(colors.peach, 0.06, "ellipse 60% 35% at 100% 0%"),
	glow(colors.indigo, 0.5, "ellipse 110% 70% at 75% 0%"),
	`linear-gradient(180deg, ${alpha(colors.night, 0.9)} 0%, ${alpha(colors.ink, 0.93)} 60%, ${alpha(colors.ink, 0.95)} 100%)`,
].join(", ");

// The spark: the highlight card's lilac to peach, top left to bottom right,
// with ink on it (11.4:1 at the lilac end, 14.1:1 at the peach end). It marks
// only a few small, special things on the dark glass: your own messages, the
// send button, a live connection's tile and the way into the goal chat. Used
// more widely it would stop being special. On the glass it stands out at
// 3.9:1 or better, even inside a Group.
export const SPARK = `linear-gradient(135deg, ${colors.lilac} 0%, ${colors.peach} 100%)`;
