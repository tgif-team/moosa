import { Pressable, StyleSheet, View } from "react-native";
import { base, colors, space } from "@/lib/theme";
import { Text } from "./Text";

const PILL_HIT_SLOP = { top: 8, bottom: 8 };

export type PillTabsProps<T extends string> = {
	options: readonly T[];
	/** Null selects no pill: the screen shows a day the pills don't name. */
	value: T | null;
	onChange: (v: T) => void;
	onDark?: boolean;
};

export function PillTabs<T extends string>({
	options,
	value,
	onChange,
	onDark = false,
}: PillTabsProps<T>) {
	return (
		<View
			accessibilityRole="tablist"
			style={[
				base.pill,
				styles.track,
				{ backgroundColor: onDark ? colors.onDarkTrack : colors.onLightTrack },
			]}
		>
			{options.map((o) => {
				const selected = o === value;
				const bg = selected ? (onDark ? colors.onDark : colors.text) : null;
				const fg = selected
					? onDark
						? colors.text
						: colors.onDark
					: onDark
						? colors.onDarkMuted
						: colors.textMuted;
				return (
					<Pressable
						key={o}
						accessibilityRole="tab"
						accessibilityState={{ selected }}
						onPress={() => onChange(o)}
						// The pill is about 28pt tall; reach 44pt without growing it.
						hitSlop={PILL_HIT_SLOP}
						style={({ pressed }) => [
							base.pill,
							styles.item,
							bg ? { backgroundColor: bg } : null,
							pressed && styles.pressed,
						]}
					>
						<Text variant="label" style={{ color: fg }}>
							{o}
						</Text>
					</Pressable>
				);
			})}
		</View>
	);
}

const styles = StyleSheet.create({
	track: { flexDirection: "row", alignSelf: "flex-start", padding: 3 },
	item: { paddingHorizontal: space.md, paddingVertical: 6 },
	pressed: { opacity: 0.7 },
});
