import { Icon } from "@/components/ui";
import { colors } from "@/lib/theme";

// The small faint arrow at the end of a row that opens something, as on the
// Settings rows. Quieter than the row's words, so it never competes with them.
export function Chevron() {
	return (
		<Icon
			name="chevron.right"
			size={13}
			weight="semibold"
			color={colors.textFaint}
		/>
	);
}
