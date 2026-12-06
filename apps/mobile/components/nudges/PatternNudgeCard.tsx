import type { Pattern } from "@moosa/shared";
import { type Href, useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { AppState, Linking, StyleSheet, View } from "react-native";
import { Button, Card, Icon, PressScale, Text } from "@/components/ui";
import {
	enableNudges,
	type NudgePermission,
	nudgePermission,
} from "@/lib/nudge-notifications";
import { nextWindow, weekdayName } from "@/lib/nudges";
import { colors, space } from "@/lib/theme";
import { StreakDots } from "./StreakDots";

const cap = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** Asks the phone again whenever the app comes back (e.g. from Settings). */
function usePermission() {
	const [status, setStatus] = useState<NudgePermission | null>(null);
	const check = useCallback(() => {
		void nudgePermission().then(setStatus);
	}, []);
	useEffect(() => {
		check();
		const sub = AppState.addEventListener("change", (s) => {
			if (s === "active") check();
		});
		return () => sub.remove();
	}, [check]);
	return [status, setStatus] as const;
}

/**
 * A pattern Moosa can nudge before (#272), on Your days: the shop, how it
 * usually goes, and when Moosa will check in next. While notifications were
 * never asked for, it carries the one-line why and "Turn on". Opens the
 * place card for the next window. Only for patterns Moosa nudges about
 * (`nudgeAt`, from the server).
 */
export function PatternNudgeCard({ pattern }: { pattern: Pattern }) {
	const router = useRouter();
	const [permission, setPermission] = usePermission();
	const [asking, setAsking] = useState(false);
	const window = pattern.window;
	if (!window || !pattern.nudgeAt) return null;

	const next = nextWindow(window);
	const day = weekdayName(next);
	const dayLong = weekdayName(next, true);
	const nudgeAt = pattern.nudgeAt;
	const who = cap(pattern.shop ?? pattern.situation.label);
	const streak = pattern.streak ?? 0;
	const detail = [
		pattern.typicalTime ? `Around ${pattern.typicalTime}` : null,
		streak >= 2
			? `${streak} weeks in a row`
			: `${pattern.matched} of the last ${pattern.of}`,
	]
		.filter(Boolean)
		.join(", ");
	const occasions = pattern.occasions?.map((o) => o.happened) ?? [];

	async function turnOn() {
		setAsking(true);
		const ok = await enableNudges();
		setAsking(false);
		setPermission(ok ? "granted" : await nudgePermission());
	}

	const open = () =>
		router.push(
			`/nudge/${pattern.id}?at=${encodeURIComponent(next.toISOString())}` as Href,
		);

	return (
		<PressScale
			onPress={open}
			accessibilityRole="button"
			accessibilityLabel={`${who} on ${pattern.situation.label}. ${detail}.`}
			accessibilityHint="Shows the cheaper places nearby"
		>
			<Card style={styles.card}>
				<View style={styles.top}>
					<View style={styles.grow}>
						<Text variant="title" numberOfLines={1}>
							{who}
						</Text>
						<Text variant="label">{`On ${pattern.situation.label}. ${detail}.`}</Text>
					</View>
					<Icon
						name="chevron.right"
						size={13}
						weight="semibold"
						color={colors.textFaint}
					/>
				</View>

				<StreakDots occasions={occasions} />

				<View style={styles.rule} />

				{permission === "undetermined" ? (
					<View style={styles.primer}>
						<Text variant="body">
							{`Want a heads-up before ${dayLong}, with a cheaper spot nearby?`}
						</Text>
						<View style={styles.primerAction}>
							<Button
								label="Turn on"
								onPress={() => void turnOn()}
								loading={asking}
							/>
						</View>
					</View>
				) : permission === "denied" ? (
					<View style={styles.line}>
						<Icon name="bell.slash" size={15} color={colors.textFaint} />
						<Text
							variant="label"
							tone="faint"
							style={styles.grow}
							onPress={() => void Linking.openSettings()}
							accessibilityRole="link"
						>
							Notifications are off. Turn them on in Settings for a heads-up.
						</Text>
					</View>
				) : permission === "granted" ? (
					<View style={styles.line}>
						<Icon name="bell" size={15} color={colors.violet} />
						<Text variant="label" style={styles.grow}>
							<Text variant="label" tone="default">{`Next: ${day}. `}</Text>
							{`I'll nudge you at ${nudgeAt}.`}
						</Text>
					</View>
				) : (
					<View style={styles.lineSpace} />
				)}
			</Card>
		</PressScale>
	);
}

const styles = StyleSheet.create({
	card: { gap: space.md, padding: space.lg },
	top: { flexDirection: "row", alignItems: "center", gap: space.md },
	grow: { flex: 1, gap: 2 },
	rule: { height: StyleSheet.hairlineWidth, backgroundColor: colors.line },
	primer: { gap: space.md },
	primerAction: { alignSelf: "flex-start" },
	line: { flexDirection: "row", alignItems: "center", gap: space.sm },
	lineSpace: { height: 16 },
});
