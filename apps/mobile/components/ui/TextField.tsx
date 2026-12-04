import { StyleSheet, TextInput, type TextInputProps, View } from "react-native";
import { colors, radius, space, type } from "@/lib/theme";
import { Text } from "./Text";

export type TextFieldProps = TextInputProps & { label: string; error?: string };

export function TextField({ label, error, style, ...rest }: TextFieldProps) {
	return (
		<View style={styles.wrap}>
			<Text variant="label">{label}</Text>
			<TextInput
				accessibilityLabel={label}
				placeholderTextColor={colors.textFaint}
				style={[styles.input, error ? styles.inputError : null, style]}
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
		padding: 14,
		borderWidth: 1,
		borderColor: "transparent",
	},
	inputError: { borderColor: colors.danger },
});
