import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { Text } from "@/components/ui";
import { space } from "@/lib/theme";

// A labelled group on the Today screen. More room above the label than below
// it, so each label reads as belonging to what follows.
export function Section({
	title,
	children,
}: {
	title: string;
	children: ReactNode;
}) {
	return (
		<View style={styles.section}>
			<Text variant="caption" tone="muted" accessibilityRole="header">
				{title}
			</Text>
			{children}
		</View>
	);
}

const styles = StyleSheet.create({
	section: { marginTop: space.xl, gap: space.sm },
});
