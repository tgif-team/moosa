import { type ComponentRef, type Ref, useRef } from "react";
import { StyleSheet, TextInput, type TextInputProps, View } from "react-native";
import { Text, useOnDark } from "@/components/ui";
import { colors, radius, space, type } from "@/lib/theme";
import { useScrollIntoView, type ViewHandle } from "./ScrollContext";

export type FieldProps = TextInputProps & {
	label: string;
	/** Keeps `label` as the accessibilityLabel but does not draw it. */
	hideLabel?: boolean;
	error?: string;
	/** Lets a screen move focus here, e.g. from the field above on Return. */
	inputRef?: Ref<ComponentRef<typeof TextInput>>;
	/** The field sits on a white card, so it gets its own visible surface. */
	onCard?: boolean;
	/** Multi-line: starts at this many lines and grows to `maxLines`. */
	lines?: number;
	maxLines?: number;
	/** Points under the field to keep in view too, e.g. its own button. */
	revealBelow?: number;
};

const PADDING = 14;
const lineHeight = type.body.lineHeight ?? 19;

// The onboarding text field, styled like the shared TextField but with: a
// visible surface on cards, optional multi-line growth, a ref for Return-key
// focus moves, and scrolling into view when focused so the pinned button and
// the keyboard never cover what is being typed.
export function Field({
	label,
	hideLabel,
	error,
	inputRef,
	onCard,
	lines,
	maxLines = 4,
	revealBelow,
	style,
	onFocus,
	onBlur,
	onContentSizeChange,
	...rest
}: FieldProps) {
	const wrap = useRef<ViewHandle>(null);
	const focused = useRef(false);
	const scrollIntoView = useScrollIntoView();
	const multiline = lines !== undefined;
	const dark = useOnDark();
	return (
		<View ref={wrap} collapsable={false} style={styles.wrap}>
			{hideLabel ? null : <Text variant="label">{label}</Text>}
			<TextInput
				ref={inputRef}
				accessibilityLabel={label}
				placeholderTextColor={dark ? colors.onDarkMuted : colors.textFaint}
				keyboardAppearance={dark ? "dark" : undefined}
				selectionColor={dark ? colors.onDark : undefined}
				multiline={multiline}
				textAlignVertical={multiline ? "top" : undefined}
				style={[
					styles.input,
					onCard && styles.onCard,
					dark && styles.dark,
					error ? (dark ? styles.errorDark : styles.error) : null,
					multiline && {
						minHeight: lineHeight * lines + PADDING * 2,
						maxHeight: lineHeight * maxLines + PADDING * 2,
					},
					style,
				]}
				onFocus={(e) => {
					focused.current = true;
					onFocus?.(e);
					scrollIntoView?.(wrap, revealBelow);
				}}
				onBlur={(e) => {
					focused.current = false;
					onBlur?.(e);
				}}
				// A growing multi-line field stays fully in view while typing.
				onContentSizeChange={(e) => {
					onContentSizeChange?.(e);
					if (multiline && focused.current) scrollIntoView?.(wrap, revealBelow);
				}}
				{...rest}
			/>
			{error ? (
				<Text variant="label" tone="danger">
					{error}
				</Text>
			) : null}
		</View>
	);
}

const styles = StyleSheet.create({
	wrap: { gap: space.xs },
	input: {
		fontSize: type.body.fontSize,
		color: colors.text,
		backgroundColor: colors.surface,
		borderRadius: radius.md,
		padding: PADDING,
		borderWidth: 1,
		borderColor: "transparent",
	},
	onCard: { backgroundColor: colors.bg, borderColor: colors.line },
	error: { borderColor: colors.danger },
	// On dark glass: translucent white with a hairline, white text.
	dark: {
		color: colors.onDark,
		backgroundColor: colors.onDarkTrack,
		borderColor: colors.onDarkLine,
		borderWidth: StyleSheet.hairlineWidth,
	},
	errorDark: { borderColor: colors.dangerOnDark, borderWidth: 1 },
});
