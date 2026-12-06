import type { Money } from "@moosa/shared";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { parseResponse } from "hono/client";
import { useRef, useState } from "react";
import { ActivityIndicator, Alert, StyleSheet } from "react-native";
import {
	BackButton,
	Button,
	Card,
	Hero,
	ListRow,
	Screen,
	Section,
	Tag,
	Text,
} from "@/components/ui";
import { api } from "@/lib/api";
import { useInjectNotification, useResetToSeed } from "@/lib/demo";
import { injectedLine, resetLine, SAMPLE_NOTIFICATIONS } from "@/lib/display";
import { useDemoGym } from "@/lib/gym";
import { playDemoNudge } from "@/lib/nudge-notifications";
import { colors, HERO_HEIGHT, space } from "@/lib/theme";

/** A bank notification for the place picked on the nudge card. */
const payText = (name: string, price: Money) =>
	`-${Number(price.amount).toLocaleString("hu-HU").replace(/\s/g, " ")} Ft értékben sikeresen vásároltál a ${name.toUpperCase()} kereskedőnél.`;

// Hidden controls for running the demo without a laptop: long-press the logo
// on Today to get here. Not part of the product, and labelled that way.
export default function DemoControls() {
	const router = useRouter();
	const inject = useInjectNotification();
	const reset = useResetToSeed();
	const [playing, setPlaying] = useState(false);
	const [played, setPlayed] = useState<string | null>(null);
	// The choice made on the place card, to pay there in one tap (#272).
	const { data: echoData } = useQuery({
		queryKey: ["nudge-echo", "demo"],
		queryFn: () => parseResponse(api.api.nudges.echo.$get()),
		refetchInterval: 4000,
	});
	const echo = echoData?.echo ?? null;
	const pay =
		echo?.status === "going" && echo.price
			? payText(echo.placeName, echo.price)
			: null;
	const play = async () => {
		if (playing) return;
		setPlaying(true);
		setPlayed(null);
		try {
			const r = await playDemoNudge(10);
			setPlayed(
				r.ok
					? `Scheduled: "${r.title}"`
					: r.reason === "permission"
						? "Notifications are off for Expo Go. Turn them on in Settings, then try again."
						: "Nothing to nudge about: reset to the seed first.",
			);
		} catch (e) {
			console.warn("[demo] Play Tuesday failed", e);
			setPlayed("That didn't go through. Check your connection and try again.");
		} finally {
			setTimeout(() => setPlaying(false), 10_000);
		}
	};
	const gym = useDemoGym();
	const [sent, setSent] = useState(0);
	// One request at a time. A ref, because two quick taps can both run before
	// the pending state has re-rendered.
	const locked = useRef(false);
	const release = () => {
		locked.current = false;
	};

	const send = (text: string) => {
		if (locked.current) return;
		locked.current = true;
		inject.mutate(text, {
			onSuccess: () => setSent((n) => n + 1),
			onSettled: release,
		});
	};

	const resetNow = () => {
		if (locked.current) return;
		locked.current = true;
		reset.mutate(undefined, { onSettled: release });
	};

	const confirmReset = () =>
		Alert.alert(
			"Reset to the seed?",
			"This replaces this account's purchases, calendar events, workouts and goals with the demo persona's. Saved pauses are cleared too.",
			[
				{ text: "Cancel", style: "cancel" },
				{ text: "Reset", style: "destructive", onPress: resetNow },
			],
		);

	return (
		<Screen
			tabBar={false}
			dock={false}
			hero={
				<Hero height={HERO_HEIGHT * 0.45}>
					<BackButton onDark />
					<Text
						variant="title"
						tone="onDark"
						accessibilityRole="header"
						style={styles.title}
					>
						Demo controls
					</Text>
					<Text variant="body" tone="onDarkMuted">
						For running the demo. Nothing here is part of Moosa itself.
					</Text>
				</Hero>
			}
		>
			<Section title="Tuesday nudge">
				<Card style={styles.reset}>
					<Text variant="body">
						Plays next Tuesday's nudge as a real notification in 10 seconds.
						Lock the phone or stay here: it buzzes either way.
					</Text>
					<Button
						label={playing ? "Buzzing in 10 s…" : "Play Tuesday 16:40"}
						onPress={play}
						loading={playing}
					/>
					{played ? (
						<Text variant="body" accessibilityLiveRegion="polite">
							{played}
						</Text>
					) : null}
					{pay && echo ? (
						<Button
							label={`Pay at ${echo.placeName}`}
							variant="secondary"
							onPress={() => send(pay)}
						/>
					) : echo?.status === "picked" ? (
						<Text variant="body" tone="muted">
							{echo.line}
						</Text>
					) : null}
				</Card>
			</Section>
			<Section title="Send a bank notification">
				<Text variant="body" tone="muted">
					Tap one to send it. It arrives as a purchase made right now.
				</Text>
				{SAMPLE_NOTIFICATIONS.map((sample) => (
					<ListRow
						key={sample.merchant}
						title={sample.merchant}
						subtitle={sample.note}
						money={sample.money}
						onPress={() => send(sample.text)}
						trailing={
							inject.isPending && inject.variables === sample.text ? (
								<ActivityIndicator color={colors.text} />
							) : (
								<Tag label="Send" />
							)
						}
					/>
				))}
				{inject.isSuccess ? (
					<Text variant="body" accessibilityLiveRegion="polite">
						{injectedLine(inject.data, sent)}
					</Text>
				) : inject.isError ? (
					<Text variant="body" accessibilityLiveRegion="polite">
						That one didn't go through. Check your connection and try again.
					</Text>
				) : null}
			</Section>
			<Section title="Weekly gym question">
				<Card style={styles.reset}>
					<Text variant="body">
						Asks "Did you get to the gym this week?" now, as Sunday 19:00 would.
						Needs a gym payment in the purchases (the seed has one). "In 10
						seconds" gives you time to lock the phone and show the banner.
					</Text>
					<Button
						label="Ask now"
						onPress={() =>
							gym.mutate(
								{},
								{
									onSuccess: (r) => {
										if (r.asked)
											router.push({
												pathname: "/gym-week",
												params: { week: r.week },
											});
									},
								},
							)
						}
						loading={gym.isPending && !gym.variables?.inSeconds}
					/>
					<Button
						label="Ask in 10 seconds"
						variant="secondary"
						onPress={() => gym.mutate({ inSeconds: 10 })}
						loading={gym.isPending && !!gym.variables?.inSeconds}
					/>
					<Button
						label="Ask after two weeks off"
						variant="ghost"
						onPress={() =>
							gym.mutate(
								{ primeStreak: true },
								{
									onSuccess: (r) => {
										if (r.asked)
											router.push({
												pathname: "/gym-week",
												params: { week: r.week },
											});
									},
								},
							)
						}
					/>
				</Card>
				{gym.isSuccess && !gym.data.asked ? (
					<Text variant="body" accessibilityLiveRegion="polite">
						This account has no gym membership in its purchases. Reset to the
						seed first.
					</Text>
				) : gym.isSuccess && gym.variables?.inSeconds ? (
					<Text variant="body" accessibilityLiveRegion="polite">
						The question arrives in 10 seconds. Lock the phone now.
					</Text>
				) : gym.isError ? (
					<Text variant="body" accessibilityLiveRegion="polite">
						The question didn't go through. Check your connection and try again.
					</Text>
				) : null}
			</Section>
			<Section title="Reset to seed">
				<Card style={styles.reset}>
					<Text variant="body">
						Puts this account back to the demo persona's purchases, calendar
						events, workouts and delivery goal. Other goals and saved pauses are
						cleared.
					</Text>
					<Button
						label="Reset to seed"
						onPress={confirmReset}
						loading={reset.isPending}
						disabled={inject.isPending}
					/>
				</Card>
				{reset.isSuccess ? (
					<Text variant="body" accessibilityLiveRegion="polite">
						{resetLine(reset.data)}
					</Text>
				) : reset.isError ? (
					<Text variant="body" accessibilityLiveRegion="polite">
						The reset didn't go through. Check your connection and try again.
					</Text>
				) : null}
			</Section>
			<Section title="Design preview">
				<Card style={styles.reset}>
					<Text variant="body">
						Every component on one page, with the motion parts at the top. Swipe
						from the left edge to come back.
					</Text>
					<Button
						variant="secondary"
						label="Open the preview"
						onPress={() => router.push("/ui")}
					/>
				</Card>
			</Section>
		</Screen>
	);
}

const styles = StyleSheet.create({
	title: { marginTop: space.xxl, marginBottom: space.sm },
	reset: { gap: space.lg },
});
