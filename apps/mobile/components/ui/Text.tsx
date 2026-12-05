import { Text as RNText, type TextProps } from "react-native";
import { colors, type TypeVariant, type } from "@/lib/theme";
import { useOnDark } from "./tone";

export type TextTone =
	| "default"
	| "muted"
	| "faint"
	| "onDark"
	| "onDarkMuted"
	| "danger";

const toneColor: Record<TextTone, string> = {
	default: colors.text,
	muted: colors.textMuted,
	faint: colors.textFaint,
	onDark: colors.onDark,
	onDarkMuted: colors.onDarkMuted,
	danger: colors.danger,
};

export type MoosaTextProps = TextProps & {
	variant?: TypeVariant;
	tone?: TextTone;
};

// On dark glass, where text has no tone of its own or a quiet one.
function darkColor(variant?: TypeVariant, tone?: TextTone) {
	if (tone === undefined)
		return variant === "label" || variant === "heroUnit"
			? colors.onDarkMuted
			: variant
				? colors.onDark
				: undefined;
	if (tone === "muted") return colors.onDarkMuted;
	if (tone === "faint") return colors.onDarkFaint;
	if (tone === "danger") return colors.dangerOnDark;
	return toneColor[tone];
}

// Without `variant` no type style is applied, so a nested <Text> inherits
// size and weight from its parent. `tone` only sets the colour. Inside a
// dark glass layer (OnDark) untoned and quiet text turns white; an explicit
// "default" stays ink, for text on a white surface.
export function Text({ variant, tone, style, ...rest }: MoosaTextProps) {
	const dark = useOnDark();
	const color = dark
		? darkColor(variant, tone)
		: tone === undefined
			? undefined
			: toneColor[tone];
	return (
		<RNText
			style={[variant && type[variant], color ? { color } : null, style]}
			{...rest}
		/>
	);
}
