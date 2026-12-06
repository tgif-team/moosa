import { StyleSheet, type TextStyle } from "react-native";

// Design tokens. Values come from docs/DESIGN.md. Screens never hard-code
// colours, font sizes or radii: they use these or the components in
// components/ui.

export const colors = {
	ink: "#070A18",
	// The hero's base gradient ends here: ink lifted toward violet.
	night: "#15133F",
	violet: "#6E5BFF",
	violetDeep: "#3A2FB0",
	indigo: "#2F45E0",
	lilac: "#C9BDFF",
	peach: "#FFD2B8",
	ice: "#A8E9F4",
	bg: "#F3F2F7",
	surface: "#FFFFFF",
	surfaceAlt: "#E9E7F0",
	line: "#DAD6E6",
	text: "#0B0A1A",
	// Both pass 4.5:1 on white, so neither is too faint to carry a fact.
	textMuted: "#5F5B75",
	textFaint: "#767287",
	onDark: "#FFFFFF",
	// Measured at the brightest point of the hero's glow: muted reaches 4.5:1
	// for small labels, faint reaches 3:1 for the large units it is used on.
	onDarkMuted: "rgba(255,255,255,0.85)",
	onDarkFaint: "rgba(255,255,255,0.6)",
	onDarkTrack: "rgba(255,255,255,0.12)",
	onDarkLine: "rgba(255,255,255,0.25)",
	onLightTrack: "rgba(255,255,255,0.7)",
	// The only non-brand colour: form errors. Score tiers are not colour-coded.
	danger: "#C03A26",
	// The same red, lifted to read on dark glass (over 7:1 on night).
	dangerOnDark: "#FF8A75",
} as const;

/** A hex token at a given opacity, for gradients and overlays. */
export function alpha(hex: string, opacity: number): string {
	const n = Number.parseInt(hex.slice(1), 16);
	const a = Math.round(opacity * 1000) / 1000;
	return `rgba(${n >> 16}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}

export const space = {
	xs: 4,
	sm: 8,
	md: 12,
	lg: 16,
	xl: 20,
	xxl: 24,
	xxxl: 32,
	huge: 48,
	screen: 18,
	rowGap: 6,
} as const;

export const radius = {
	sm: 10,
	md: 18,
	lg: 30,
	pill: 999,
} as const;

export type TypeVariant =
	| "displayLarge"
	| "display"
	| "hero"
	| "heroUnit"
	| "figure"
	| "stat"
	| "title"
	| "body"
	| "amount"
	| "label"
	| "caption"
	| "tag";

export const type: Record<TypeVariant, TextStyle> = {
	// The one headline on a full-screen hero (onboarding steps, welcome).
	// Words, not numbers, so no tabular numerals.
	display: {
		fontSize: 34,
		fontWeight: "600",
		letterSpacing: -1,
		lineHeight: 40,
	},
	// The sign-in and sign-up title: `display`, a step larger.
	displayLarge: {
		fontSize: 38,
		fontWeight: "600",
		letterSpacing: -1.1,
		lineHeight: 44,
	},
	// Numbers keep their width as they change (9 to 10, a score ticking).
	hero: {
		fontSize: 76,
		fontWeight: "600",
		letterSpacing: -3,
		fontVariant: ["tabular-nums"],
	},
	heroUnit: {
		fontSize: 26,
		fontWeight: "500",
		letterSpacing: -0.5,
		color: colors.textFaint,
	},
	// A card's one big number: between the hero and a stat.
	figure: {
		fontSize: 28,
		fontWeight: "600",
		letterSpacing: -0.8,
		fontVariant: ["tabular-nums"],
	},
	stat: {
		fontSize: 19,
		fontWeight: "600",
		letterSpacing: -0.4,
		fontVariant: ["tabular-nums"],
	},
	title: { fontSize: 18, fontWeight: "600", letterSpacing: -0.2 },
	body: { fontSize: 14, fontWeight: "400", lineHeight: 19 },
	amount: { fontSize: 15, fontWeight: "500" },
	label: { fontSize: 12, fontWeight: "500", color: colors.textMuted },
	// Section labels only. Uppercase slows reading, so content never uses it.
	caption: {
		fontSize: 11,
		fontWeight: "600",
		letterSpacing: 0.6,
		textTransform: "uppercase",
	},
	// The words inside a Tag, in sentence case.
	tag: { fontSize: 11, fontWeight: "600", letterSpacing: 0.2 },
};

export const TAB_BAR_HEIGHT = 64;
export const HERO_HEIGHT = 340;

export const base = StyleSheet.create({
	screen: { flex: 1, backgroundColor: colors.bg },
	card: {
		backgroundColor: colors.surface,
		borderRadius: radius.md,
		padding: 14,
	},
	row: {
		flexDirection: "row",
		alignItems: "center",
		justifyContent: "space-between",
	},
	pill: { borderRadius: radius.pill },
	displayLarge: type.displayLarge,
	display: type.display,
	hero: type.hero,
	heroUnit: type.heroUnit,
	figure: type.figure,
	stat: type.stat,
	title: type.title,
	body: type.body,
	amount: type.amount,
	label: type.label,
	caption: type.caption,
	tag: type.tag,
});
