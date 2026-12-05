import { StyleSheet, View } from "react-native";
import { space } from "@/lib/theme";
import { Chip } from "./Chip";

export type ChipGroupProps = {
	options: readonly string[];
	selected: readonly string[];
	onToggle: (option: string) => void;
	accessibilityLabel: string;
	/** Pick-one: chips read as radio buttons. Selection logic stays with the caller. */
	single?: boolean;
};

/** Chips that wrap onto as many lines as they need. Multi-select unless `single`. */
export function ChipGroup({
	options,
	selected,
	onToggle,
	accessibilityLabel,
	single,
}: ChipGroupProps) {
	return (
		<View
			accessibilityLabel={accessibilityLabel}
			accessibilityRole={single ? "radiogroup" : undefined}
			style={styles.wrap}
		>
			{options.map((o) => (
				<Chip
					key={o}
					label={o}
					selected={selected.includes(o)}
					role={single ? "radio" : "checkbox"}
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
