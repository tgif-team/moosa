import { useId, useState } from "react";
import {
	InputAccessoryView,
	Keyboard,
	Platform,
	Pressable,
	StyleSheet,
	TextInput,
	View,
} from "react-native";
import { Chip } from "@/components/onboarding/Chip";
import { Button, Icon, Text, useOnDark } from "@/components/ui";
import { base, colors, radius, space, type } from "@/lib/theme";

// The pieces every "what was this?" card is made of (#235): the answers
// with Moosa's guess already chosen, the user's own words, and Done. A tap
// only chooses; nothing is saved before Done. After saving, a receipt says
// what it was filed as, with Undo.

export type Choice = { id: string; label: string };

/** Show "n left" once the words come this close to the limit. */
const COUNT_FROM = 40;

/**
 * The answers as chips, one chosen at most. Those past the first few wait
 * behind "Something else", which opens them in place (and opens by itself
 * when the chosen one is among them).
 */
export function Choices({
	label,
	shown,
	more = [],
	picked,
	onPick,
	moreLabel,
}: {
	/** The question, for a screen reader. */
	label: string;
	shown: readonly Choice[];
	more?: readonly Choice[];
	picked: string | null;
	onPick: (id: string | null) => void;
	moreLabel: string;
}) {
	const [open, setOpen] = useState(() => more.some((c) => c.id === picked));
	const visible = open ? [...shown, ...more] : shown;
	return (
		<View
			accessibilityRole="radiogroup"
			accessibilityLabel={label}
			style={styles.chips}
		>
			{visible.map((c) => (
				<Chip
					key={c.id}
					role="radio"
					label={c.label}
					selected={picked === c.id}
					// A second tap on the chosen one lets it go: words alone are enough.
					onPress={() => onPick(picked === c.id ? null : c.id)}
				/>
			))}
			{more.length > 0 && !open ? (
				<Chip
					role="checkbox"
					label={moreLabel}
					selected={false}
					onPress={() => setOpen(true)}
				/>
			) : null}
		</View>
	);
}

/** The card's Done, repeated on a bar over the keyboard while typing. */
export type KeyboardDone = {
	label: string;
	onPress: () => void;
	enabled: boolean;
	saving: boolean;
};

/**
 * The user's own words: one field, growing with what is typed, up to the
 * limit. Return closes the keyboard. While typing, a bar over the keyboard
 * carries Done (and what is left of the limit), so Done is never hidden.
 */
export function Words({
	label,
	placeholder,
	value,
	onChange,
	max,
	countLine,
	done,
}: {
	label: string;
	placeholder: string;
	value: string;
	onChange: (text: string) => void;
	max: number;
	countLine: (left: number) => string;
	done?: KeyboardDone;
}) {
	const dark = useOnDark();
	const left = max - value.length;
	const barId = useId();
	const withBar = done !== undefined && Platform.OS === "ios";
	return (
		<View style={styles.words}>
			<TextInput
				inputAccessoryViewID={withBar ? barId : undefined}
				keyboardAppearance={dark ? "dark" : undefined}
				selectionColor={dark ? colors.onDark : undefined}
				accessibilityLabel={label}
				placeholder={placeholder}
				placeholderTextColor={dark ? colors.onDarkFaint : colors.textFaint}
				value={value}
				onChangeText={onChange}
				maxLength={max}
				multiline
				submitBehavior="blurAndSubmit"
				returnKeyType="done"
				style={[styles.input, dark && styles.inputDark]}
			/>
			{left <= COUNT_FROM ? (
				<Text variant="label" tone="muted" style={styles.count}>
					{countLine(left)}
				</Text>
			) : null}
			{withBar && done ? (
				<InputAccessoryView nativeID={barId}>
					<View style={[styles.bar, dark && styles.barDark]}>
						<Text variant="label" tone="muted" style={styles.barCount}>
							{left <= COUNT_FROM ? countLine(left) : ""}
						</Text>
						<Pressable
							accessibilityRole="button"
							accessibilityLabel={done.label}
							accessibilityState={{
								disabled: !done.enabled || done.saving,
								busy: done.saving,
							}}
							disabled={!done.enabled || done.saving}
							hitSlop={8}
							onPress={() => {
								Keyboard.dismiss();
								done.onPress();
							}}
							style={({ pressed }) => [
								base.pill,
								styles.barDone,
								dark && styles.barDoneDark,
								(!done.enabled || done.saving) && styles.barDoneOff,
								pressed && styles.pressed,
							]}
						>
							<Text variant="amount" tone={dark ? "default" : "onDark"}>
								{done.label}
							</Text>
						</Pressable>
					</View>
				</InputAccessoryView>
			) : null}
		</View>
	);
}

/** "Not now" on the left, Done filling the rest: never under a floating button. */
export function Actions({
	done,
	onDone,
	canDone,
	saving,
	later,
	onLater,
	laterBusy,
}: {
	done: string;
	onDone: () => void;
	canDone: boolean;
	saving: boolean;
	later?: string;
	onLater?: () => void;
	laterBusy?: boolean;
}) {
	return (
		<View style={styles.actions}>
			{later && onLater ? (
				<Pressable
					accessibilityRole="button"
					accessibilityLabel={later}
					disabled={laterBusy || saving}
					hitSlop={8}
					onPress={onLater}
					style={({ pressed }) => [styles.later, pressed && styles.pressed]}
				>
					<Text variant="amount" tone="muted">
						{later}
					</Text>
				</Pressable>
			) : null}
			<View style={styles.done}>
				<Button
					label={done}
					onPress={onDone}
					disabled={!canDone}
					loading={saving}
				/>
			</View>
		</View>
	);
}

/** After saving: what it was filed as, and Undo while it is on screen. */
export function Receipt({
	line,
	detail,
	undo,
	onUndo,
	undoing,
	onPress,
}: {
	line: string;
	detail?: string | null;
	undo: string;
	onUndo: () => void;
	undoing: boolean;
	/** A tap on the receipt itself (the card moves on sooner). */
	onPress?: () => void;
}) {
	const dark = useOnDark();
	return (
		<Pressable
			accessibilityRole="summary"
			accessibilityLabel={[line, detail].filter(Boolean).join(" ")}
			onPress={onPress}
			style={styles.receipt}
		>
			<View style={[styles.tick, dark && styles.tickDark]}>
				<Icon
					name="checkmark"
					size={14}
					weight="bold"
					color={dark ? colors.text : colors.onDark}
				/>
			</View>
			<View style={styles.receiptText}>
				<Text variant="amount">{line}</Text>
				{detail ? (
					<Text variant="label" tone="muted">
						{detail}
					</Text>
				) : null}
			</View>
			<Pressable
				accessibilityRole="button"
				accessibilityLabel={undo}
				disabled={undoing}
				hitSlop={12}
				onPress={onUndo}
				style={({ pressed }) => [styles.undo, pressed && styles.pressed]}
			>
				<Text
					variant="amount"
					tone={undoing ? "muted" : undefined}
					style={styles.undoText}
				>
					{undo}
				</Text>
			</Pressable>
		</Pressable>
	);
}

const styles = StyleSheet.create({
	chips: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
	words: { gap: space.xs },
	// The card is white, so the field sits on the page colour to be seen.
	input: {
		minHeight: 48,
		maxHeight: 180,
		paddingHorizontal: 14,
		paddingTop: 13,
		paddingBottom: 13,
		borderRadius: radius.md,
		fontSize: type.body.fontSize,
		lineHeight: 20,
		color: colors.text,
		backgroundColor: colors.bg,
		textAlignVertical: "top",
	},
	inputDark: { color: colors.onDark, backgroundColor: colors.onDarkTrack },
	count: { alignSelf: "flex-end" },
	actions: {
		flexDirection: "row",
		alignItems: "center",
		gap: space.lg,
	},
	later: { minHeight: 44, justifyContent: "center", paddingRight: space.xs },
	done: { flex: 1 },
	pressed: { opacity: 0.6 },
	receipt: {
		flexDirection: "row",
		alignItems: "center",
		gap: space.md,
		minHeight: 44,
	},
	tick: {
		width: 26,
		height: 26,
		borderRadius: 13,
		alignItems: "center",
		justifyContent: "center",
		backgroundColor: colors.text,
	},
	tickDark: { backgroundColor: colors.onDark },
	receiptText: { flex: 1, gap: 2 },
	undo: { minHeight: 44, justifyContent: "center", paddingLeft: space.sm },
	undoText: { textDecorationLine: "underline" },
	bar: {
		flexDirection: "row",
		alignItems: "center",
		justifyContent: "space-between",
		gap: space.md,
		paddingHorizontal: space.lg,
		paddingVertical: space.sm,
		backgroundColor: colors.surface,
		borderTopWidth: StyleSheet.hairlineWidth,
		borderTopColor: colors.line,
	},
	barDark: { backgroundColor: colors.ink, borderTopColor: colors.onDarkLine },
	barCount: { flex: 1 },
	barDone: {
		minHeight: 36,
		paddingHorizontal: space.lg,
		justifyContent: "center",
		backgroundColor: colors.text,
	},
	barDoneDark: { backgroundColor: colors.onDark },
	barDoneOff: { opacity: 0.4 },
});
