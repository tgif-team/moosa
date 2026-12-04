import { StyleSheet } from "react-native";

export const styles = StyleSheet.create({
	flex: { flex: 1 },
	container: { flex: 1, justifyContent: "center", padding: 24, gap: 12 },
	input: {
		borderWidth: 1,
		borderColor: "#ccc",
		borderRadius: 8,
		padding: 12,
		fontSize: 16,
	},
	button: {
		backgroundColor: "#111",
		borderRadius: 8,
		padding: 14,
		alignItems: "center",
	},
	buttonText: { color: "#fff", fontSize: 16 },
	disabled: { opacity: 0.5 },
	error: { color: "#c00" },
	text: { fontSize: 16 },
});
