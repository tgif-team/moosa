import { Children, Fragment, isValidElement, type ReactNode } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { colors, radius, space } from "@/lib/theme";
import { Icon, type IconName } from "./Icon";
import { Text } from "./Text";

// A settings-style list: rows inside one white rounded group, split by thin
// lines that start after the icon, as on iOS.

const TILE = 30;
const PAD = space.lg;

export function Group({ children }: { children: ReactNode }) {
	const rows = Children.toArray(children).filter(isValidElement);
	return (
		<View style={styles.group}>
			{rows.map((row, i) => (
				<Fragment key={row.key ?? i}>
					{i > 0 ? <View style={styles.line} /> : null}
					{row}
				</Fragment>
			))}
		</View>
	);
}

/**
 * The square behind a row's icon. `on` is a live connection: violet with a
 * white icon. Otherwise light grey with an ink icon.
 */
export function IconTile({
	name,
	on = false,
	size = TILE,
}: {
	name: IconName;
	on?: boolean;
	size?: number;
}) {
	return (
		<View
			style={[
				styles.tile,
				{
					width: size,
					height: size,
					backgroundColor: on ? colors.violet : colors.surfaceAlt,
				},
			]}
		>
			<Icon
				name={name}
				size={Math.round(size * 0.55)}
				color={on ? colors.onDark : colors.text}
			/>
		</View>
	);
}

export type GroupRowProps = {
	title: string;
	detail?: string;
	/** A source row: its icon on a tile. */
	tile?: { name: IconName; on?: boolean };
	/** An action row: a bare icon in the brand violet. */
	icon?: IconName;
	onPress?: () => void;
	/** Opens something: shows the chevron. */
	chevron?: boolean;
	trailing?: ReactNode;
	busy?: boolean;
	accessibilityLabel?: string;
};

export function GroupRow({
	title,
	detail,
	tile,
	icon,
	onPress,
	chevron = false,
	trailing,
	busy = false,
	accessibilityLabel,
}: GroupRowProps) {
	return (
		<Pressable
			disabled={!onPress || busy}
			onPress={onPress}
			accessibilityRole={onPress ? "button" : undefined}
			accessibilityLabel={accessibilityLabel}
			accessibilityState={{ busy, disabled: busy }}
			style={({ pressed }) => [styles.row, pressed && styles.pressed]}
		>
			{tile ? <IconTile name={tile.name} on={tile.on} /> : null}
			{icon ? (
				<View style={styles.iconBox}>
					<Icon name={icon} color={colors.violet} />
				</View>
			) : null}
			<View style={styles.text}>
				<Text variant="amount" numberOfLines={1}>
					{title}
				</Text>
				{detail ? (
					<Text variant="label" numberOfLines={2}>
						{detail}
					</Text>
				) : null}
			</View>
			{busy ? <ActivityIndicator color={colors.textMuted} /> : trailing}
			{chevron && !busy ? (
				<Icon
					name="chevron.right"
					size={13}
					weight="semibold"
					color={colors.textFaint}
				/>
			) : null}
		</Pressable>
	);
}

/** A small text action at the end of a row, such as "Remove". */
export function RowAction({
	label,
	onPress,
	accessibilityLabel,
}: {
	label: string;
	onPress: () => void;
	accessibilityLabel?: string;
}) {
	return (
		<Pressable
			accessibilityRole="button"
			accessibilityLabel={accessibilityLabel ?? label}
			onPress={onPress}
			hitSlop={10}
			style={({ pressed }) => [styles.action, pressed && styles.pressed]}
		>
			<Text variant="amount" tone="muted">
				{label}
			</Text>
		</Pressable>
	);
}

const styles = StyleSheet.create({
	group: {
		backgroundColor: colors.surface,
		borderRadius: radius.md,
		overflow: "hidden",
	},
	line: {
		height: StyleSheet.hairlineWidth,
		backgroundColor: colors.line,
		marginLeft: PAD + TILE + space.md,
	},
	row: {
		flexDirection: "row",
		alignItems: "center",
		gap: space.md,
		minHeight: 56,
		paddingHorizontal: PAD,
		paddingVertical: space.md,
	},
	pressed: { backgroundColor: colors.bg },
	tile: {
		borderRadius: radius.sm - 2,
		alignItems: "center",
		justifyContent: "center",
	},
	iconBox: { width: TILE, alignItems: "center" },
	text: { flex: 1, gap: 2 },
	action: { minHeight: 44, justifyContent: "center" },
});
