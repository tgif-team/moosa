import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import {
	Button,
	GlassSheet,
	type IconName,
	IconTile,
	Text,
	useOnDark,
} from "@/components/ui";
import { space } from "@/lib/theme";

// One pop-up's body: its icon, name and state on top (the part you can pull
// down), then a short line on what it does, then its rows, in a glass layer.
// An optional footer (see SheetSave) stays pinned under the rows.
export function Sheet({
	icon,
	title,
	status,
	on,
	about,
	footer,
	children,
}: {
	icon: IconName;
	title: string;
	status: string;
	on: boolean;
	about: string;
	footer?: ReactNode;
	children?: ReactNode;
}) {
	return (
		<GlassSheet
			footer={footer}
			header={
				<View style={styles.head}>
					<IconTile name={icon} on={on} size={44} />
					<View style={styles.flex}>
						<Text variant="title" accessibilityRole="header">
							{title}
						</Text>
						<Text variant="label">{status}</Text>
					</View>
				</View>
			}
		>
			<Text variant="body" tone="muted">
				{about}
			</Text>
			{children}
		</GlassSheet>
	);
}

/** A message under the rows: what just happened, or what went wrong. */
export function SheetNote({
	text,
	error = false,
}: {
	text: string | null;
	error?: boolean;
}) {
	const dark = useOnDark();
	if (!text) return null;
	return (
		<Text variant="body" tone={error ? "danger" : dark ? "onDark" : "default"}>
			{text}
		</Text>
	);
}

/**
 * A pop-up's Save, pinned in its footer so it never moves the rows. Dimmed
 * until something changed, busy while saving, then "Saved". A failed save
 * says why just above it.
 */
export function SheetSave({
	changed,
	saving,
	saved,
	error,
	onPress,
}: {
	changed: boolean;
	saving: boolean;
	saved: boolean;
	error: string | null;
	onPress: () => void;
}) {
	return (
		<>
			<SheetNote text={error} error />
			<Button
				label={saved && !changed ? "Saved" : "Save"}
				onPress={onPress}
				disabled={!changed && !saving}
				loading={saving}
			/>
		</>
	);
}

const styles = StyleSheet.create({
	head: { flexDirection: "row", alignItems: "center", gap: space.md },
	flex: { flex: 1, gap: 2 },
});
