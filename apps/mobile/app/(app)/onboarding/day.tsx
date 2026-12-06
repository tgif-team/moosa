import * as Calendar from "expo-calendar";
import { useEffect, useState } from "react";
import { AppState, Linking, Pressable, StyleSheet, View } from "react-native";
import { Field } from "@/components/onboarding/Field";
import { StepScreen } from "@/components/onboarding/StepScreen";
import { Text } from "@/components/ui";
import { errorText, useAddCalendarLink } from "@/lib/connections-data";
import { onboardingApi } from "@/lib/onboarding/api";
import {
	type CalendarSource,
	checkCalendarLink,
	connectedLine,
	syncWindow,
	toDeviceEvents,
} from "@/lib/onboarding/calendar";
import { calendarAiSetting } from "@/lib/onboarding/calendar-ai";
import { useOnboarding, useStep } from "@/lib/onboarding/store";
import { useSavePrivacySettings } from "@/lib/settings";
import { space } from "@/lib/theme";

const LATER = "Moosa couldn't connect just now. You could try again later.";

/** Settings keeps its own wording for the same actions. */
const PHONE_LABEL = "Use my calendar app";
const LINK_MODE_LABEL = "Add a calendar link";
const ADD_LINK_LABEL = "Add link";

type Mode = "phone" | "link";
type DeviceState = "idle" | "connecting" | "denied";

export default function DayStep() {
	const { answers, setAnswers } = useOnboarding();
	const step = useStep("day");
	const saveSettings = useSavePrivacySettings();
	const [device, setDevice] = useState<DeviceState>("idle");
	const [mode, setMode] = useState<Mode>("phone");
	const [link, setLink] = useState("");
	const [deviceError, setDeviceError] = useState<string | null>(null);
	const addLink = useAddCalendarLink();
	const [linking, setLinking] = useState(false);

	const sources = answers.calendars;
	const connected = sources.length > 0;
	const connecting = device === "connecting";
	const busy = connecting || linking;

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
	 * Turns the AI reading calendar titles on before anything is connected, so
	 * a failed save never connects a calendar without it. Settings turns it off.
	 */
	async function saveAiOn(): Promise<boolean> {
		try {
			await saveSettings.mutateAsync(calendarAiSetting("ai"));
			return true;
		} catch {
			return false;
		}
	}

	async function connectPhone() {
		if (busy) return;
		setDeviceError(null);
		setDevice("connecting");
		if (!(await saveAiOn())) {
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

	async function submitLink() {
		if (busy) return;
		const checked = checkCalendarLink(link);
		if ("error" in checked) {
			setDeviceError(checked.error);
			return;
		}
		setDeviceError(null);
		setLinking(true);
		try {
			if (!(await saveAiOn())) {
				setDeviceError(LATER);
				return;
			}
			const res = (await addLink.mutateAsync(checked.url)) as {
				source: CalendarSource;
			};
			addSource(res.source);
			setLink("");
		} catch (e) {
			setDeviceError(errorText(e, LATER));
		} finally {
			setLinking(false);
		}
	}

	function switchMode(next: Mode) {
		if (busy) return;
		setDeviceError(null);
		setMode(next);
	}

	async function remove(source: CalendarSource) {
		const res = await onboardingApi.removeCalendarSource(source.id);
		if (res.ok || res.status === 404)
			setAnswers({ calendars: sources.filter((s) => s.id !== source.id) });
	}

	// One primary: the connect action until a calendar is in, then Continue.
	const inLink = mode === "link" && !connected;
	const denied = device === "denied" && !connected && !inLink;
	const primary = connected
		? {
				label: "Continue",
				onPress: () => void step.goNext(),
				loading: step.saving,
			}
		: inLink
			? {
					label: ADD_LINK_LABEL,
					onPress: () => void submitLink(),
					loading: linking,
				}
			: denied
				? {
						label: "Open Settings",
						onPress: () => {
							Linking.openSettings().catch(() => {});
						},
					}
				: {
						label: PHONE_LABEL,
						onPress: () => void connectPhone(),
						loading: connecting,
					};

	return (
		<StepScreen
			scene={1}
			centered
			icon="calendar"
			title="Connect your calendar"
			why="So Moosa can see what kind of day you had."
			progress={step.progress}
			onBack={busy ? () => {} : step.goBack}
			onSkip={
				connected
					? undefined
					: () => {
							if (!step.saving && !busy) void step.goNext();
						}
			}
			primary={primary}
			secondary={
				connected
					? undefined
					: inLink
						? {
								label: PHONE_LABEL,
								onPress: () => switchMode("phone"),
								disabled: busy,
							}
						: {
								label: LINK_MODE_LABEL,
								onPress: () => switchMode("link"),
								disabled: busy,
							}
			}
			error={
				[step.error, connected ? null : deviceError]
					.filter(Boolean)
					.join(" ") || null
			}
		>
			{inLink ? (
				<Field
					label="Calendar link"
					hideLabel
					placeholder="Paste your calendar link"
					value={link}
					onChangeText={(t) => {
						setLink(t);
						setDeviceError(null);
					}}
					autoCapitalize="none"
					autoCorrect={false}
					keyboardType="url"
					returnKeyType="done"
					editable={!busy}
					onSubmitEditing={() => void submitLink()}
				/>
			) : null}
			{sources.map((s) => (
				<Connected key={s.id} source={s} onRemove={() => remove(s)} />
			))}
			{denied && !connected ? (
				<Text variant="body" tone="muted" style={styles.center}>
					Calendar access is off. You could turn it on in Settings.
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
			<Text variant="body" style={[styles.flex, styles.center]}>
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
	center: { textAlign: "center" },
	link: { minHeight: 44, justifyContent: "center" },
});
