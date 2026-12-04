import { StyleSheet } from "react-native";
import { colors, radius, space, type } from "@/lib/theme";

// Legacy styles for the auth screens. Prefer components/ui and lib/theme in
// new code; these keys stay so existing screens keep compiling.
export const styles = StyleSheet.create({
	flex: { flex: 1, backgroundColor: colors.bg },
	container: {
		flex: 1,
		justifyContent: "center",
		padding: space.xxl,
		gap: space.md,
	},
	input: {
		backgroundColor: colors.surface,
		borderRadius: radius.md,
		padding: 14,
		fontSize: 16,
		color: colors.text,
	},
	button: {
		backgroundColor: colors.text,
		borderRadius: radius.pill,
		padding: space.lg,
		alignItems: "center",
	},
	buttonText: { color: colors.onDark, fontSize: 16, fontWeight: "600" },
	disabled: { opacity: 0.5 },
	error: { ...type.body, color: colors.danger },
	text: { fontSize: 16, color: colors.text },
});
