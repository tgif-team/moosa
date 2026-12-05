import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { space } from "@/lib/theme";
import { Text } from "./Text";
import { useOnDark } from "./tone";

// A labelled group of content on a screen. More room above the label than below
// it, so each label reads as belonging to what follows.
export function Section({
	title,
	children,
}: {
	title: string;
	children: ReactNode;
}) {
	const dark = useOnDark();
	return (
		<View style={styles.section}>
			<Text
				variant="caption"
				tone={dark ? "onDarkMuted" : "muted"}
				accessibilityRole="header"
			>
				{title}
			</Text>
			{children}
		</View>
	);
}

const styles = StyleSheet.create({
	section: { marginTop: space.xl, gap: space.sm },
});
