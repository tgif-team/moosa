import { Children, Fragment, isValidElement, type ReactNode } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { colors, radius, space } from "@/lib/theme";
import { SPARK } from "./glass";
import { Icon, type IconName } from "./Icon";
import { Text } from "./Text";
import { useOnDark } from "./tone";

// A settings-style list: rows inside one rounded group, split by thin lines
// that start after the icon, as on iOS. White on light screens; translucent
// white with white text inside a dark glass layer.

const TILE = 30;
const PAD = space.lg;

export function Group({ children }: { children: ReactNode }) {
	const dark = useOnDark();
	const rows = Children.toArray(children).filter(isValidElement);
	return (
		<View style={[styles.group, dark && styles.groupDark]}>
			{rows.map((row, i) => (
				<Fragment key={row.key ?? i}>
					{i > 0 ? (
						<View style={[styles.line, dark && styles.lineDark]} />
					) : null}
					{row}
				</Fragment>
			))}
		</View>
	);
}

/**
 * The square behind a row's icon. `on` is a live connection: the highlight
 * card's lilac to peach with an ink icon (11:1 or better). Otherwise light grey with an ink icon, or translucent white
 * with a white icon on dark glass.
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
	const dark = useOnDark();
	const off = dark ? colors.onDarkTrack : colors.surfaceAlt;
	return (
		<View
			style={[
				styles.tile,
				{
					width: size,
					height: size,
					backgroundColor: on ? colors.lilac : off,
				},
				on && styles.tileOn,
			]}
		>
			<Icon
				name={name}
				size={Math.round(size * 0.55)}
				color={dark && !on ? colors.onDark : colors.text}
			/>
		</View>
	);
}

export type GroupRowProps = {
	title: string;
	detail?: string;
	/** A source row: its icon on a tile. */
	tile?: { name: IconName; on?: boolean };
	/** An action row: a bare icon, brand violet (white on dark glass). */
	icon?: IconName;
	onPress?: () => void;
	/** Opens something: shows the chevron. */
	chevron?: boolean;
	trailing?: ReactNode;
	busy?: boolean;
	/** A destructive row: red icon and title. */
	danger?: boolean;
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
	danger = false,
	accessibilityLabel,
}: GroupRowProps) {
	const dark = useOnDark();
	return (
		<Pressable
			disabled={!onPress || busy}
			onPress={onPress}
			accessibilityRole={onPress ? "button" : undefined}
			accessibilityLabel={accessibilityLabel}
			accessibilityState={{ busy, disabled: busy }}
			style={({ pressed }) => [
				styles.row,
				pressed && (dark ? styles.pressedDark : styles.pressed),
			]}
		>
			{tile ? <IconTile name={tile.name} on={tile.on} /> : null}
			{icon ? (
				<View style={styles.iconBox}>
					<Icon
						name={icon}
						color={
							danger
								? dark
									? colors.dangerOnDark
									: colors.danger
								: dark
									? colors.onDark
									: colors.violet
						}
					/>
				</View>
			) : null}
			<View style={styles.text}>
				<Text
					variant="amount"
					tone={danger ? "danger" : dark ? "onDark" : "default"}
					numberOfLines={1}
				>
					{title}
				</Text>
				{detail ? (
					<Text
						variant="label"
						tone={dark ? "onDarkMuted" : undefined}
						numberOfLines={2}
					>
						{detail}
					</Text>
				) : null}
			</View>
			{busy ? (
				<ActivityIndicator
					color={dark ? colors.onDarkMuted : colors.textMuted}
				/>
			) : (
				trailing
			)}
			{chevron && !busy ? (
				<Icon
					name="chevron.right"
					size={13}
					weight="semibold"
					color={dark ? colors.onDarkFaint : colors.textFaint}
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
	const dark = useOnDark();
	return (
		<Pressable
			accessibilityRole="button"
			accessibilityLabel={accessibilityLabel ?? label}
			onPress={onPress}
			hitSlop={10}
			style={({ pressed }) => [styles.action, pressed && styles.pressed]}
		>
			<Text variant="amount" tone={dark ? "onDarkMuted" : "muted"}>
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
	groupDark: { backgroundColor: colors.onDarkTrack },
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
	lineDark: { backgroundColor: colors.onDarkTrack },
	pressed: { backgroundColor: colors.bg },
	pressedDark: { backgroundColor: colors.onDarkTrack },
	tile: {
		borderRadius: radius.sm - 2,
		alignItems: "center",
		justifyContent: "center",
	},
	tileOn: { backgroundImage: SPARK },
	iconBox: { width: TILE, alignItems: "center" },
	text: { flex: 1, gap: 2 },
	action: { minHeight: 44, justifyContent: "center" },
});
