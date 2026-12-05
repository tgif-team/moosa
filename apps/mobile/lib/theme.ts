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
	textMuted: "#6B6780",
	textFaint: "#A6A3B3",
	onDark: "#FFFFFF",
	onDarkMuted: "rgba(255,255,255,0.6)",
	onDarkFaint: "rgba(255,255,255,0.45)",
	onDarkTrack: "rgba(255,255,255,0.12)",
	onDarkLine: "rgba(255,255,255,0.25)",
	onLightTrack: "rgba(255,255,255,0.7)",
	// The only non-brand colour: form errors. Score tiers are not colour-coded.
	danger: "#C03A26",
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
	| "hero"
	| "heroUnit"
	| "stat"
	| "title"
	| "body"
	| "amount"
	| "label"
	| "caption";

export const type: Record<TypeVariant, TextStyle> = {
	hero: { fontSize: 76, fontWeight: "600", letterSpacing: -3 },
	heroUnit: {
		fontSize: 26,
		fontWeight: "500",
		letterSpacing: -0.5,
		color: colors.textFaint,
	},
	stat: { fontSize: 19, fontWeight: "600", letterSpacing: -0.4 },
	title: { fontSize: 18, fontWeight: "600", letterSpacing: -0.2 },
	body: { fontSize: 14, fontWeight: "400", lineHeight: 19 },
	amount: { fontSize: 15, fontWeight: "500" },
	label: { fontSize: 11, fontWeight: "500", color: colors.textMuted },
	caption: {
		fontSize: 10,
		fontWeight: "600",
		letterSpacing: 0.6,
		textTransform: "uppercase",
	},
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
	hero: type.hero,
	heroUnit: type.heroUnit,
	stat: type.stat,
	title: type.title,
	body: type.body,
	amount: type.amount,
	label: type.label,
	caption: type.caption,
});
