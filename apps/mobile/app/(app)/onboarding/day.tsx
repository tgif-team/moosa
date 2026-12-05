import * as Calendar from "expo-calendar";
import { useState } from "react";
import { Linking, Pressable, StyleSheet, View } from "react-native";
import { ChipGroup, toggle } from "@/components/onboarding/ChipGroup";
import { Field } from "@/components/onboarding/Field";
import { StepScreen } from "@/components/onboarding/StepScreen";
import { Button, Card, Text } from "@/components/ui";
import { onboardingApi } from "@/lib/onboarding/api";
import {
	ACTIVITY_CHIPS,
	type CalendarSource,
	checkCalendarLink,
	connectedLine,
	syncWindow,
	toDeviceEvents,
} from "@/lib/onboarding/calendar";
import { useOnboarding, useStep } from "@/lib/onboarding/store";
import { space } from "@/lib/theme";

const LATER = "Moosa couldn't connect just now. You could try again later.";

type DeviceState = "idle" | "connecting" | "denied";

export default function DayStep() {
	const { answers, setAnswers } = useOnboarding();
	const step = useStep("day");
	const [device, setDevice] = useState<DeviceState>("idle");
	const [deviceError, setDeviceError] = useState<string | null>(null);
	const [link, setLink] = useState("");
	const [linkBusy, setLinkBusy] = useState(false);
	const [linkError, setLinkError] = useState<string | null>(null);
	const [chips, setChips] = useState(answers.activities.chips);
	const [note, setNote] = useState(answers.activities.note);
	const [confirmSkip, setConfirmSkip] = useState(false);
	const [savingActivities, setSavingActivities] = useState(false);

	const sources = answers.calendars;
	const phoneSource = sources.find((s) => s.kind === "device");
	const linkSources = sources.filter((s) => s.kind === "link");
	const nothing =
		sources.length === 0 && chips.length === 0 && note.trim() === "";

	function addSource(source: CalendarSource) {
		setAnswers({
			calendars: [...sources.filter((s) => s.id !== source.id), source],
		});
		setConfirmSkip(false);
	}

	async function connectPhone() {
		setDeviceError(null);
		setDevice("connecting");
		try {
			// Asked only now, after the user tapped and read why.
			const permission = await Calendar.requestCalendarPermissions();
			if (!permission.granted) {
				setDevice("denied");
				return;
			}
			const calendars = await Calendar.getCalendars(Calendar.EntityTypes.EVENT);
			const { from, to } = syncWindow();
			const events = calendars.length
				? await Calendar.listEvents(calendars, from, to)
				: [];
			const res = await onboardingApi.syncDeviceCalendar(
				toDeviceEvents(events),
			);
			if (!res.ok) throw new Error(String(res.status));
			addSource(res.data.source);
			setDevice("idle");
		} catch {
			setDevice("idle");
			setDeviceError(LATER);
		}
	}

	async function addLink() {
		const checked = checkCalendarLink(link);
		if ("error" in checked) {
			setLinkError(checked.error);
			return;
		}
		setLinkError(null);
		setLinkBusy(true);
		const res = await onboardingApi.addCalendarLink(checked.url);
		setLinkBusy(false);
		if (!res.ok) {
			const body = res.body as { error?: unknown } | null;
			setLinkError(
				res.status === 400 && typeof body?.error === "string"
					? body.error
					: LATER,
			);
			return;
		}
		setLink("");
		addSource(res.data.source);
	}

	async function remove(source: CalendarSource) {
		const res = await onboardingApi.removeCalendarSource(source.id);
		if (res.ok || res.status === 404)
			setAnswers({ calendars: sources.filter((s) => s.id !== source.id) });
	}

	async function next() {
		const changed =
			chips.join("\n") !== answers.activities.chips.join("\n") ||
			note.trim() !== answers.activities.note;
		if (changed) {
			setSavingActivities(true);
			const res = await onboardingApi.saveActivities(chips, note.trim());
			setSavingActivities(false);
			if (!res.ok && res.status !== 404) {
				step.setError("That didn't save. Check your connection and try again.");
				return;
			}
			setAnswers({ activities: { chips, note: note.trim() } });
		}
		await step.goNext();
	}

	function onContinue() {
		if (nothing && !confirmSkip) {
			setConfirmSkip(true);
			return;
		}
		void next();
	}

	return (
		<StepScreen
			title="Connect your day"
			why="Moosa links your spending to the day you had. That's what makes it more than a tracker."
			progress={step.progress}
			onBack={step.goBack}
			onSkip={() =>
				confirmSkip || !nothing ? step.goNext() : setConfirmSkip(true)
			}
			primary={{
				label: confirmSkip ? "Continue without" : "Continue",
				onPress: confirmSkip ? () => step.goNext() : onContinue,
				loading: savingActivities || step.saving,
			}}
			secondary={
				confirmSkip
					? { label: "Connect my day", onPress: () => setConfirmSkip(false) }
					: undefined
			}
			notice={
				confirmSkip ? (
					<Text variant="body" tone="muted" style={styles.center}>
						Moosa will work as a simple tracker. You can connect your day any
						time.
					</Text>
				) : null
			}
			error={step.error}
		>
			<Card variant="highlight" style={styles.gap}>
				<Text variant="amount">What your calendar adds</Text>
				<Text variant="body">
					With your calendar, Moosa can tell what kind of day you had and see
					the planned ones coming. Without it you still get spending tracking
					and your goals, just no day context.
				</Text>
			</Card>

			<Card style={styles.gap}>
				<Text variant="amount">This phone's calendar</Text>
				{phoneSource ? (
					<Connected
						source={phoneSource}
						onRemove={() => remove(phoneSource)}
					/>
				) : (
					<>
						<Text variant="body" tone="muted">
							Moosa reads event titles and times from the last 90 days and the
							next 30. Your phone will ask for permission next.
						</Text>
						{device === "denied" ? (
							<>
								<Text variant="body" tone="danger">
									Calendar access is off. You could turn it on in Settings, or
									add a calendar link below.
								</Text>
								<Button
									label="Open Settings"
									onPress={() => Linking.openSettings().catch(() => {})}
								/>
							</>
						) : (
							<Button
								label="Connect this phone's calendar"
								onPress={connectPhone}
								loading={device === "connecting"}
							/>
						)}
						{deviceError ? (
							<Text variant="body" tone="danger">
								{deviceError}
							</Text>
						) : null}
					</>
				)}
			</Card>

			<Card style={styles.gap}>
				<Text variant="amount">A calendar link</Text>
				<Text variant="body" tone="muted">
					Paste your calendar's private iCal link, for example from Google
					Calendar or Outlook.
				</Text>
				{linkSources.map((s) => (
					<Connected key={s.id} source={s} onRemove={() => remove(s)} />
				))}
				<Field
					onCard
					label="Calendar link"
					placeholder="https://…"
					value={link}
					onChangeText={setLink}
					autoCapitalize="none"
					autoCorrect={false}
					keyboardType="url"
					error={linkError ?? undefined}
					// Keeps "Add link" in view under the field while typing.
					revealBelow={space.huge + space.md}
				/>
				<Button
					label="Add link"
					onPress={addLink}
					loading={linkBusy}
					disabled={!link.trim()}
				/>
			</Card>

			<View style={styles.section}>
				<Text variant="amount">What do you usually do in a week?</Text>
				<Text variant="body" tone="muted">
					Pick any that fit. It helps Moosa read your days, with or without a
					calendar.
				</Text>
				<ChipGroup
					accessibilityLabel="What you usually do in a week"
					options={ACTIVITY_CHIPS}
					selected={chips}
					onToggle={(c) => {
						setChips(toggle(chips, c));
						setConfirmSkip(false);
					}}
				/>
				<Field
					label="Anything else? (optional)"
					placeholder="e.g. football on Tuesdays"
					value={note}
					onChangeText={setNote}
					maxLength={500}
				/>
			</View>
		</StepScreen>
	);
}

function Connected({
	source,
	onRemove,
}: {
	source: CalendarSource;
	onRemove: () => void;
}) {
	return (
		<View style={styles.connected}>
			<Text variant="body" style={styles.flex}>
				{`✓  ${connectedLine(source)}`}
			</Text>
			<Pressable
				accessibilityRole="button"
				accessibilityLabel={`Remove ${source.label}`}
				onPress={onRemove}
				hitSlop={8}
				style={styles.link}
			>
				<Text variant="amount" tone="muted">
					Remove
				</Text>
			</Pressable>
		</View>
	);
}

const styles = StyleSheet.create({
	gap: { gap: space.sm },
	section: { gap: space.sm, marginTop: space.md },
	connected: { flexDirection: "row", alignItems: "center", gap: space.sm },
	flex: { flex: 1 },
	link: { minHeight: 44, justifyContent: "center" },
	center: { textAlign: "center" },
});
