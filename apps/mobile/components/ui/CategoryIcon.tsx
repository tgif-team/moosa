import { StyleSheet, View } from "react-native";
import { categoryLook, wash } from "@/lib/categories";
import { Icon } from "./Icon";

// A category's icon on a soft wash of its colour (#267, D12): the one place
// the category palette appears, so categories read apart at a glance.
export function CategoryIcon({
	category,
	kind = "out",
	size = 40,
}: {
	category: string | null;
	kind?: "in" | "out";
	size?: number;
}) {
	const look = categoryLook(category, kind);
	return (
		<View
			style={[
				styles.tile,
				{
					width: size,
					height: size,
					borderRadius: size * 0.32,
					backgroundColor: wash(look.color),
				},
			]}
		>
			<Icon name={look.icon} size={size * 0.46} color={look.color} />
		</View>
	);
}

const styles = StyleSheet.create({
	tile: { alignItems: "center", justifyContent: "center" },
});
