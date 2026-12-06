import { Pressable, StyleSheet, TextInput, View } from "react-native";
import { Icon } from "@/components/ui";
import { SPARK } from "@/components/ui/glass";
import { colors, radius, space, type } from "@/lib/theme";

const SEND = 36;

// Moosa's input, pinned under the conversation on dark glass, above the
// keyboard: it grows with what you type (up to five lines, then scrolls), and
// a round send button only lights up, in the same lilac to peach as your
// messages, with something to send.
export function ChatComposer({
	value,
	onChange,
	onSend,
	busy,
	placeholder,
	maxLength,
}: {
	value: string;
	onChange: (text: string) => void;
	onSend: () => void;
	busy: boolean;
	placeholder: string;
	maxLength: number;
}) {
	const canSend = value.trim().length > 0 && !busy;
	return (
		<View style={styles.bar}>
			<TextInput
				value={value}
				onChangeText={onChange}
				placeholder={placeholder}
				placeholderTextColor={colors.onDarkFaint}
				selectionColor={colors.onDark}
				cursorColor={colors.onDark}
				keyboardAppearance="dark"
				accessibilityLabel="Message to Moosa"
				multiline
				maxLength={maxLength}
				style={styles.input}
			/>
			<Pressable
				accessibilityRole="button"
				accessibilityLabel="Send to Moosa"
				accessibilityState={{ disabled: !canSend }}
				disabled={!canSend}
				onPress={onSend}
				hitSlop={6}
				style={({ pressed }) => [
					styles.send,
					canSend ? styles.on : styles.off,
					pressed && styles.pressed,
				]}
			>
				<Icon
					name="arrow.up"
					size={18}
					weight="bold"
					color={canSend ? colors.text : colors.onDarkFaint}
				/>
			</Pressable>
		</View>
	);
}

const styles = StyleSheet.create({
	bar: {
		flexDirection: "row",
		alignItems: "flex-end",
		gap: space.sm,
	},
	input: {
		flex: 1,
		maxHeight: 120,
		minHeight: SEND + space.xs,
		fontSize: type.body.fontSize,
		color: colors.onDark,
		backgroundColor: colors.onDarkTrack,
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: colors.onDarkLine,
		borderRadius: radius.md,
		paddingHorizontal: space.lg,
		paddingTop: 10,
		paddingBottom: 10,
	},
	send: {
		width: SEND,
		height: SEND,
		marginBottom: 2,
		borderRadius: SEND / 2,
		alignItems: "center",
		justifyContent: "center",
	},
	on: { backgroundColor: colors.lilac, backgroundImage: SPARK },
	off: { backgroundColor: colors.onDarkTrack },
	pressed: { transform: [{ scale: 0.95 }], opacity: 0.85 },
});
