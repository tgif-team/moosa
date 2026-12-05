import { SymbolView, type SymbolViewProps } from "expo-symbols";
import { View } from "react-native";
import { colors } from "@/lib/theme";

export type IconName = SymbolViewProps["name"];

// An SF Symbol, the system's own icons, so a settings-style list looks native.
// Android has no SF Symbols: there the icon's space is kept empty, so rows
// still line up.
export function Icon({
	name,
	size = 20,
	color = colors.text,
	weight = "medium",
}: {
	name: IconName;
	size?: number;
	color?: string;
	weight?: SymbolViewProps["weight"];
}) {
	return (
		<SymbolView
			name={name}
			size={size}
			tintColor={color}
			weight={weight}
			type="monochrome"
			fallback={<View style={{ width: size, height: size }} />}
		/>
	);
}
