import { type Href, useRouter } from "expo-router";
import { Pressable, StyleSheet, View } from "react-native";
import { BigNumber, Icon, Text } from "@/components/ui";
import { splitSigned, useSafeToSpend } from "@/lib/balance";
import { colors, space } from "@/lib/theme";

const DAY = new Intl.DateTimeFormat("en-GB", {
	weekday: "short",
	day: "numeric",
	month: "short",
	timeZone: "Europe/Budapest",
});

/** "until payday, Fri 10 Jan" or "until the month's end". */
export function untilWords(s: { until: string; untilPayday: boolean }) {
	return s.untilPayday
		? `until payday, ${DAY.format(new Date(s.until))}`
		: "until the month's end";
}

// Safe to spend per day (#270, D11), as the Goals hero's one number: the
// balance, minus bills still due and saving set aside, over the days left.
// A tap shows how Moosa got it.
export function SafeToSpendHero() {
	const router = useRouter();
	const safe = useSafeToSpend();
	const s = safe.data;
	const open = () => router.push("/balance" as Href);
	if (!s) return <BigNumber value="" onDark loading />;
	if (!s.perDay)
		return (
			<Pressable onPress={open} accessibilityRole="button" style={styles.add}>
				<Text variant="title" tone="onDark">
					What's safe to spend each day?
				</Text>
				<View style={styles.link}>
					<Text variant="body" tone="onDarkMuted">
						Add your balance and Moosa works it out
					</Text>
					<Icon name="chevron.right" size={11} color={colors.onDarkFaint} />
				</View>
			</Pressable>
		);
	const { value, unit, negative } = splitSigned(s.perDay);
	return (
		<Pressable
			onPress={open}
			accessibilityRole="button"
			accessibilityHint="Shows how Moosa worked it out"
			style={styles.block}
		>
			<Text variant="label" tone="onDarkMuted">
				Safe to spend
			</Text>
			<BigNumber value={value} unit={`${unit} a day`} onDark />
			<View style={styles.link}>
				<Text variant="body" tone="onDarkMuted">
					{negative
						? `Bills and saving need more than is there ${untilWords(s)}`
						: `${s.days} ${s.days === 1 ? "day" : "days"} ${untilWords(s)}`}
				</Text>
				<Icon name="chevron.right" size={11} color={colors.onDarkFaint} />
			</View>
		</Pressable>
	);
}

const styles = StyleSheet.create({
	block: { gap: 2 },
	add: { gap: space.xs },
	link: { flexDirection: "row", alignItems: "center", gap: space.xs },
});
