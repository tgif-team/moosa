import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { type IconName, IconTile, Text } from "@/components/ui";
import { space } from "@/lib/theme";

// The body of one connection's sheet: its icon, name and state on top, then
// a short line on what it does, then its rows. The sheet sizes to this.
export function Sheet({
	icon,
	title,
	status,
	on,
	about,
	children,
}: {
	icon: IconName;
	title: string;
	status: string;
	on: boolean;
	about: string;
	children?: ReactNode;
}) {
	const insets = useSafeAreaInsets();
	return (
		<View style={[styles.sheet, { paddingBottom: insets.bottom + space.lg }]}>
			<View style={styles.head}>
				<IconTile name={icon} on={on} size={44} />
				<View style={styles.flex}>
					<Text variant="title" accessibilityRole="header">
						{title}
					</Text>
					<Text variant="label">{status}</Text>
				</View>
			</View>
			<Text variant="body" tone="muted">
				{about}
			</Text>
			{children}
		</View>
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
	if (!text) return null;
	return (
		<Text variant="body" tone={error ? "danger" : "default"}>
			{text}
		</Text>
	);
}

const styles = StyleSheet.create({
	sheet: {
		paddingHorizontal: space.screen,
		paddingTop: space.xxxl,
		gap: space.lg,
	},
	head: { flexDirection: "row", alignItems: "center", gap: space.md },
	flex: { flex: 1, gap: 2 },
});
