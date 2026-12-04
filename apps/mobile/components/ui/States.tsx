import { ActivityIndicator, StyleSheet, View } from "react-native";
import { colors, space } from "@/lib/theme";
import { Button } from "./Button";
import { Text } from "./Text";

export function Loading({ label = "One sec…" }: { label?: string }) {
	return (
		<View style={styles.wrap} accessibilityRole="progressbar">
			<ActivityIndicator color={colors.violet} />
			<Text variant="body" tone="muted">
				{label}
			</Text>
		</View>
	);
}

export function Empty({
	title,
	action,
}: {
	title: string;
	action?: { label: string; onPress: () => void };
}) {
	return (
		<View style={styles.wrap}>
			<Text variant="body" tone="muted" style={styles.center}>
				{title}
			</Text>
			{action ? (
				<Button
					variant="secondary"
					label={action.label}
					onPress={action.onPress}
				/>
			) : null}
		</View>
	);
}

export function ErrorState({
	message = "That didn't load. Try again?",
	onRetry,
}: {
	message?: string;
	onRetry?: () => void;
}) {
	return (
		<View style={styles.wrap}>
			<Text variant="body" tone="muted" style={styles.center}>
				{message}
			</Text>
			{onRetry ? (
				<Button variant="secondary" label="Try again" onPress={onRetry} />
			) : null}
		</View>
	);
}

const styles = StyleSheet.create({
	wrap: {
		alignItems: "center",
		justifyContent: "center",
		gap: space.md,
		paddingVertical: space.xxxl,
	},
	center: { textAlign: "center" },
});
