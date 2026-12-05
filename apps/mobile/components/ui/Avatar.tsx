import { StyleSheet, View } from "react-native";
import { colors } from "@/lib/theme";
import { Text } from "./Text";

// A lilac circle with the person's initials, sized by its caller.
export function Avatar({ initials, size }: { initials: string; size: number }) {
	return (
		<View
			style={[
				styles.circle,
				{ width: size, height: size, borderRadius: size / 2 },
			]}
		>
			<Text
				variant="stat"
				tone="default"
				style={{ fontSize: Math.round(size * 0.4), lineHeight: size }}
			>
				{initials}
			</Text>
		</View>
	);
}

const styles = StyleSheet.create({
	circle: {
		backgroundColor: colors.lilac,
		alignItems: "center",
		justifyContent: "center",
	},
});
