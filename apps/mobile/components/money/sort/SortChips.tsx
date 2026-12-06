import type { SortChoice } from "@moosa/shared";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { Icon, PressScale, Text } from "@/components/ui";
import { tap } from "@/lib/haptics";
import { shownChoices, sortCopy } from "@/lib/sort-core";
import { colors, radius, space } from "@/lib/theme";

// The answers for one payment (#317): one tap saves. Moosa's suggestion is
// lit before any tap (violet wash and a sparkle); the saved answer is ink.

export function SortChips({
	choices,
	more = [],
	picked,
	suggested,
	busy,
	onPick,
	label,
}: {
	choices: readonly SortChoice[];
	/** Behind "More…": every other category. */
	more?: readonly SortChoice[];
	picked: string | null;
	suggested: string | null;
	busy?: boolean;
	onPick: (choice: SortChoice) => void;
	/** The question, for a screen reader. */
	label: string;
}) {
	const [open, setOpen] = useState(false);
	// What it is now and Moosa's pick lead the row, as first drawn: chips
	// never jump around under a finger.
	const [lead] = useState(() => [picked, suggested]);
	const pool = [
		...choices,
		...more.filter(
			(m) => lead.includes(m.id) && !choices.some((c) => c.id === m.id),
		),
	];
	const first = shownChoices(pool, open, lead);
	const extra = open
		? more.filter((m) => !pool.some((c) => c.id === m.id))
		: [];
	const hidden = !open && (pool.length > first.length || more.length > 0);
	return (
		<View
			accessibilityRole="radiogroup"
			accessibilityLabel={label}
			style={styles.chips}
		>
			{[...first, ...extra].map((c) => {
				const on = picked === c.id;
				const lit = !on && picked === null && suggested === c.id;
				return (
					<PressScale
						key={c.id}
						accessibilityRole="radio"
						accessibilityState={{ checked: on, disabled: busy }}
						accessibilityLabel={
							lit ? `${c.label}, Moosa's suggestion` : c.label
						}
						disabled={busy}
						onPress={() => {
							if (on) return;
							tap();
							onPick(c);
						}}
						style={[styles.chip, lit && styles.lit, on && styles.on]}
					>
						{lit ? (
							<Icon name="sparkles" size={12} color={colors.violet} />
						) : on ? (
							<Icon
								name="checkmark"
								size={12}
								weight="bold"
								color={colors.onDark}
							/>
						) : null}
						<Text
							variant="amount"
							tone={on ? "onDark" : "default"}
							style={lit ? styles.litText : undefined}
						>
							{c.label}
						</Text>
					</PressScale>
				);
			})}
			{hidden ? (
				<PressScale
					accessibilityRole="button"
					onPress={() => setOpen(true)}
					style={[styles.chip, styles.quiet]}
				>
					<Text variant="amount" tone="muted">
						{sortCopy.more}
					</Text>
				</PressScale>
			) : null}
		</View>
	);
}

const styles = StyleSheet.create({
	chips: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
	chip: {
		minHeight: 40,
		flexDirection: "row",
		alignItems: "center",
		gap: 6,
		paddingHorizontal: 14,
		borderRadius: radius.pill,
		backgroundColor: colors.surfaceAlt,
	},
	lit: {
		backgroundColor: "rgba(110, 91, 255, 0.10)",
		borderWidth: 1,
		borderColor: "rgba(110, 91, 255, 0.45)",
	},
	litText: { color: colors.violetDeep },
	on: { backgroundColor: colors.text },
	quiet: {
		backgroundColor: "transparent",
		borderWidth: 1,
		borderColor: colors.line,
	},
});
