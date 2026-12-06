import { ActivityIndicator, Pressable, StyleSheet } from "react-native";
import { base, colors, space } from "@/lib/theme";
import { Text } from "./Text";
import { useOnDark } from "./tone";

export type ButtonProps = {
	label: string;
	onPress: () => void;
	variant?: "primary" | "secondary" | "ghost";
	disabled?: boolean;
	loading?: boolean;
};

const fg = {
	primary: colors.onDark,
	secondary: colors.text,
	ghost: colors.text,
} as const;

export function Button({
	label,
	onPress,
	variant = "primary",
	disabled = false,
	loading = false,
}: ButtonProps) {
	const inactive = disabled || loading;
	// On dark glass the ink button would disappear: it turns white instead,
	// and a ghost's ink words turn white.
	const dark = useOnDark();
	const flip = dark && variant === "primary";
	const color = flip
		? colors.text
		: dark && variant === "ghost"
			? colors.onDark
			: fg[variant];
	return (
		<Pressable
			accessibilityRole="button"
			accessibilityState={{ disabled: inactive, busy: loading }}
			onPress={onPress}
			disabled={inactive}
			style={({ pressed }) => [
				base.pill,
				styles.button,
				styles[variant],
				flip && styles.primaryOnDark,
				pressed && styles.pressed,
				disabled && styles.disabled,
			]}
		>
			{loading ? (
				<ActivityIndicator color={color} />
			) : (
				<Text variant="amount" style={[styles.label, { color }]}>
					{label}
				</Text>
			)}
		</Pressable>
	);
}

const styles = StyleSheet.create({
	button: {
		minHeight: 50,
		paddingHorizontal: space.xxl,
		paddingVertical: space.sm,
		alignItems: "center",
		justifyContent: "center",
	},
	// A label that wraps (e.g. the calendar AI choice) stays centred.
	label: { textAlign: "center" },
	primary: { backgroundColor: colors.text },
	primaryOnDark: { backgroundColor: colors.onDark },
	// The edge keeps it a button on a white card too (Adjust in the check-in).
	secondary: {
		backgroundColor: colors.surface,
		borderWidth: 1,
		borderColor: colors.line,
	},
	ghost: { backgroundColor: "transparent" },
	pressed: { opacity: 0.8 },
	disabled: { opacity: 0.5 },
});
