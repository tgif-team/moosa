import * as Calendar from "expo-calendar";
import { useEffect, useState } from "react";
import { AppState, Linking, Pressable, StyleSheet, View } from "react-native";
import { StepScreen } from "@/components/onboarding/StepScreen";
import { Text } from "@/components/ui";
import { onboardingApi } from "@/lib/onboarding/api";
import {
	type CalendarSource,
	connectedLine,
	syncWindow,
	toDeviceEvents,
} from "@/lib/onboarding/calendar";
import {
	type CalendarAiChoice,
	calendarAiSetting,
} from "@/lib/onboarding/calendar-ai";
import { useOnboarding, useStep } from "@/lib/onboarding/store";
import { useSavePrivacySettings } from "@/lib/settings";
import { space } from "@/lib/theme";

const LATER = "Moosa couldn't connect just now. You could try again later.";

/** The connect button here; Settings keeps its own wording for the same action. */
const CONNECT_LABEL = "Connect calendar";
const CONNECT_PLAIN_LABEL = "Connect without AI";

type DeviceState = "idle" | "connecting" | "denied";

export default function DayStep() {
	const { answers, setAnswers } = useOnboarding();
	const step = useStep("day");
	const saveSettings = useSavePrivacySettings();
	const [device, setDevice] = useState<DeviceState>("idle");
	const [deviceChoice, setDeviceChoice] = useState<CalendarAiChoice>("ai");
	const [deviceError, setDeviceError] = useState<string | null>(null);

	const sources = answers.calendars;
	const connected = sources.length > 0;
	const connecting = device === "connecting";

	// After granting access in Settings and coming back, let the user connect.
	useEffect(() => {
		if (device !== "denied") return;
		const sub = AppState.addEventListener("change", (state) => {
			if (state !== "active") return;
			Calendar.getCalendarPermissions()
				.then((p) => {
					if (p.granted) setDevice("idle");
				})
				.catch(() => {});
		});
		return () => sub.remove();
	}, [device]);

	function addSource(source: CalendarSource) {
		setAnswers({
			calendars: [...sources.filter((s) => s.id !== source.id), source],
		});
	}

	/**
	 * Saves whether the AI may read calendar titles before anything is
	 * connected, so a failed save never leaves the AI reading them against
	 * the user's choice.
	 */
	async function saveChoice(choice: CalendarAiChoice): Promise<boolean> {
		try {
			await saveSettings.mutateAsync(calendarAiSetting(choice));
			return true;
		} catch {
			return false;
		}
	}

	async function connectPhone(choice: CalendarAiChoice) {
		if (connecting) return;
		setDeviceError(null);
		setDeviceChoice(choice);
		setDevice("connecting");
		if (!(await saveChoice(choice))) {
			setDevice("idle");
			setDeviceError(LATER);
			return;
		}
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

	async function remove(source: CalendarSource) {
		const res = await onboardingApi.removeCalendarSource(source.id);
		if (res.ok || res.status === 404)
			setAnswers({ calendars: sources.filter((s) => s.id !== source.id) });
	}

	// One primary: the connect action until a calendar is in, then Continue.
	const denied = device === "denied" && !connected;
	const primary = connected
		? {
				label: "Continue",
				onPress: () => void step.goNext(),
				loading: step.saving,
			}
		: denied
			? {
					label: "Open Settings",
					onPress: () => {
						Linking.openSettings().catch(() => {});
					},
				}
			: {
					label: CONNECT_LABEL,
					onPress: () => void connectPhone("ai"),
					loading: connecting && deviceChoice === "ai",
					disabled: connecting && deviceChoice === "plain",
				};

	return (
		<StepScreen
			title="Connect your calendar"
			why="So Moosa can see what kind of day you had."
			progress={step.progress}
			onBack={step.goBack}
			onSkip={
				connected
					? undefined
					: () => {
							if (!step.saving) void step.goNext();
						}
			}
			primary={primary}
			secondary={
				connected || denied
					? undefined
					: {
							label: CONNECT_PLAIN_LABEL,
							onPress: () => void connectPhone("plain"),
							loading: connecting && deviceChoice === "plain",
							disabled: connecting && deviceChoice === "ai",
						}
			}
			error={step.error}
		>
			{sources.map((s) => (
				<Connected key={s.id} source={s} onRemove={() => remove(s)} />
			))}
			{connected ? null : denied ? (
				<Text variant="body" tone="muted">
					Calendar access is off. You could turn it on in Settings.
				</Text>
			) : (
				<Text variant="body" tone="muted">
					Moosa keeps event titles and times, 90 days back and 30 ahead. With
					AI, Mistral reads the titles.
				</Text>
			)}
			{deviceError && !connected ? (
				<Text variant="body" tone="danger">
					{deviceError}
				</Text>
			) : null}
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
				{connectedLine(source)}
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
	connected: { flexDirection: "row", alignItems: "center", gap: space.sm },
	flex: { flex: 1 },
	link: { minHeight: 44, justifyContent: "center" },
});
