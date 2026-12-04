import { Text as RNText, type TextProps } from "react-native";
import { colors, type TypeVariant, type } from "@/lib/theme";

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

// Without `variant` no type style is applied, so a nested <Text> inherits
// size and weight from its parent. `tone` only sets the colour.
export function Text({ variant, tone, style, ...rest }: MoosaTextProps) {
	const color = tone === undefined ? undefined : toneColor[tone];
	return (
		<RNText
			style={[variant && type[variant], color ? { color } : null, style]}
			{...rest}
		/>
	);
}
