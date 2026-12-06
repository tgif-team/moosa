import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { LOADING_WAIT } from "@/lib/motion";
import { space } from "@/lib/theme";
import { Button } from "./Button";
import { LoadingMark } from "./LoadingMark";
import { Text } from "./Text";
import { useOnDark } from "./tone";

// `delay` (ms) keeps the loading moment away on fast loads: nothing shows
// until the wait is long enough to need explaining. By default it is the
// motion kit's `LOADING_WAIT`, so a fast load never shows it for a blink.
export function Loading({
	label = "One sec…",
	delay = LOADING_WAIT,
	quiet = false,
}: {
	label?: string;
	delay?: number;
	/** Draws only the mark; `label` stays as the accessibilityLabel. */
	quiet?: boolean;
}) {
	const dark = useOnDark();
	const [visible, setVisible] = useState(delay <= 0);
	useEffect(() => {
		if (delay <= 0) return;
		const timer = setTimeout(() => setVisible(true), delay);
		return () => clearTimeout(timer);
	}, [delay]);
	if (!visible) return null;
	return (
		<View
			style={styles.wrap}
			accessible={quiet || undefined}
			accessibilityRole="progressbar"
			accessibilityLabel={quiet ? label : undefined}
		>
			<LoadingMark />
			{quiet ? null : (
				<Text variant="body" tone={dark ? "onDarkMuted" : "muted"}>
					{label}
				</Text>
			)}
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
	retrying = false,
}: {
	message?: string;
	onRetry?: () => void;
	retrying?: boolean;
}) {
	const dark = useOnDark();
	return (
		<View style={styles.wrap}>
			<Text
				variant="body"
				tone={dark ? "onDarkMuted" : "muted"}
				style={styles.center}
			>
				{message}
			</Text>
			{onRetry ? (
				<Button
					variant="secondary"
					label="Try again"
					onPress={onRetry}
					loading={retrying}
				/>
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
