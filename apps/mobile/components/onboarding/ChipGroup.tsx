import { StyleSheet, View } from "react-native";
import { space } from "@/lib/theme";
import { Chip } from "./Chip";

export type ChipGroupProps = {
	options: readonly string[];
	selected: readonly string[];
	onToggle: (option: string) => void;
	accessibilityLabel: string;
};

/** Chips that wrap onto as many lines as they need. Multi-select: checkboxes. */
export function ChipGroup({
	options,
	selected,
	onToggle,
	accessibilityLabel,
}: ChipGroupProps) {
	return (
		<View accessibilityLabel={accessibilityLabel} style={styles.wrap}>
			{options.map((o) => (
				<Chip
					key={o}
					label={o}
					selected={selected.includes(o)}
					role="checkbox"
					onPress={() => onToggle(o)}
				/>
			))}
		</View>
	);
}

export function toggle(list: readonly string[], item: string): string[] {
	return list.includes(item) ? list.filter((x) => x !== item) : [...list, item];
}

const styles = StyleSheet.create({
	wrap: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
});
