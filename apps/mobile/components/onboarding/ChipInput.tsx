import { Keyboard, Pressable, StyleSheet, View } from "react-native";
import { Icon } from "@/components/ui";
import {
	addChipWords,
	type ChipLimits,
	presetFor,
} from "@/lib/onboarding/chip-input";
import { colors, space } from "@/lib/theme";
import { ChipGroup } from "./ChipGroup";
import { Field } from "./Field";

export type ChipInputProps = {
	/** The preset chips. */
	options: readonly string[];
	/** The preset chips that are picked. */
	selected: readonly string[];
	/** Returns false when the pick did not happen (e.g. the list is full). */
	onToggle: (option: string) => boolean | undefined;
	/** Your own chips, shown after the presets, always picked. */
	custom: readonly string[];
	onCustomChange: (custom: string[]) => void;
	/** The words in the field that are not added yet. */
	typed: string;
	onTypedChange: (typed: string) => void;
	limits: ChipLimits;
	/** The chips' accessibilityLabel. */
	groupLabel: string;
	/** The field's accessibilityLabel (never drawn). */
	fieldLabel: string;
	placeholder: string;
	/** An add error, or null once it is cleared by the next edit. */
	onError: (message: string | null) => void;
};

const ADD = 44;

// Preset chips plus your own: type words, tap the plus (or Return) and they
// become a picked chip at the end of the list; tapping that chip removes it.
// Made for the dark hero.
export function ChipInput({
	options,
	selected,
	onToggle,
	custom,
	onCustomChange,
	typed,
	onTypedChange,
	limits,
	groupLabel,
	fieldLabel,
	placeholder,
	onError,
}: ChipInputProps) {
	const pending = typed.trim().length > 0;

	function add() {
		// Done on an empty field just closes the keyboard.
		if (!typed.trim()) {
			Keyboard.dismiss();
			return;
		}
		// Words that spell a preset pick that preset (nothing if it is picked).
		const preset = presetFor(options, typed);
		if (preset) {
			onError(null);
			if (!selected.includes(preset) && onToggle(preset) === false) return;
			onTypedChange("");
			return;
		}
		const res = addChipWords(custom, typed, limits, options);
		onError(res.error);
		if (res.error) return;
		if (res.chips.length !== custom.length) onCustomChange(res.chips);
		onTypedChange("");
	}

	return (
		<>
			<ChipGroup
				accessibilityLabel={groupLabel}
				options={[...options, ...custom]}
				selected={[...selected, ...custom]}
				onToggle={(c) => {
					onError(null);
					if (custom.includes(c)) onCustomChange(custom.filter((x) => x !== c));
					else onToggle(c);
				}}
			/>
			<View style={styles.row}>
				<View style={styles.flex}>
					<Field
						label={fieldLabel}
						hideLabel
						placeholder={placeholder}
						value={typed}
						onChangeText={(t) => {
							onError(null);
							onTypedChange(t);
						}}
						onSubmitEditing={add}
						returnKeyType="done"
						submitBehavior="submit"
						maxLength={limits.maxLength}
					/>
				</View>
				<Pressable
					accessibilityRole="button"
					accessibilityLabel={pending ? `Add “${typed.trim()}”` : "Add"}
					accessibilityState={{ disabled: !pending }}
					disabled={!pending}
					onPress={add}
					hitSlop={4}
					style={({ pressed }) => [
						styles.add,
						pending ? styles.addOn : styles.addOff,
						pressed && styles.pressed,
					]}
				>
					<Icon
						name="plus"
						size={18}
						weight="bold"
						color={pending ? colors.text : colors.onDarkFaint}
					/>
				</Pressable>
			</View>
		</>
	);
}

const styles = StyleSheet.create({
	row: { flexDirection: "row", gap: space.sm, alignItems: "center" },
	flex: { flex: 1 },
	add: {
		width: ADD,
		height: ADD,
		borderRadius: ADD / 2,
		alignItems: "center",
		justifyContent: "center",
	},
	// Picked chips are white with ink on the hero; the plus matches them.
	addOn: { backgroundColor: colors.onDark },
	addOff: {
		backgroundColor: colors.onDarkTrack,
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: colors.onDarkLine,
	},
	pressed: { transform: [{ scale: 0.95 }] },
});
