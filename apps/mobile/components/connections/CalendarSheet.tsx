import type { CalendarSource } from "@moosa/shared";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Linking } from "react-native";
import { Field } from "@/components/onboarding/Field";
import { Button, Group, GroupRow, RowAction, Text } from "@/components/ui";
import { calendarDetail } from "@/lib/connections";
import {
	CalendarDenied,
	errorText,
	LATER,
	useAddCalendarLink,
	useCalendarSources,
	usePhoneCalendarSync,
	useRemoveCalendarSource,
} from "@/lib/connections-data";
import { useSourceGifts } from "@/lib/days-data";
import { checkCalendarLink, PAST_DAYS } from "@/lib/onboarding/calendar";
import {
	asksCalendarAi,
	type CalendarAiChoice,
	calendarAiCopy,
	calendarAiExplain,
	calendarAiSetting,
	calendarAiState,
} from "@/lib/onboarding/calendar-ai";
import { usePrivacySettings, useSavePrivacySettings } from "@/lib/settings";
import { Gift } from "./Gift";
import { Sheet, SheetNote } from "./Sheet";

const ABOUT =
	"Moosa reads event titles and times, so it can tell what kind of day you had.";

function eventsLine(source: CalendarSource): string {
	const n = source.eventsStored;
	if (n === 0) return `No events in the last ${PAST_DAYS} days yet`;
	return n === 1 ? "1 event" : `${n} events`;
}

/** What the AI choice is for: this phone's calendar, or the link typed in. */
type Asking = { what: "phone" } | { what: "link"; url: string };

// The phone's calendar and calendar links, as in onboarding's "Connect your
// day" step, with add, update and remove. The first calendar connected here
// asks onboarding's AI choice (#92); the text says what the AI reads now.
export function CalendarSheet() {
	const router = useRouter();
	const query = useCalendarSources();
	const privacy = usePrivacySettings();
	const saveSettings = useSavePrivacySettings();
	const phoneSync = usePhoneCalendarSync();
	const addLink = useAddCalendarLink();
	const remove = useRemoveCalendarSource();
	const [denied, setDenied] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [link, setLink] = useState("");
	const [linkError, setLinkError] = useState<string | null>(null);
	const [asking, setAsking] = useState<Asking | null>(null);
	const [choosing, setChoosing] = useState<CalendarAiChoice | null>(null);

	const gifts = useSourceGifts();
	const calendarGift = gifts.data?.sources.find((g) => g.source === "calendar");
	const sources = query.data?.sources ?? [];
	const phone = sources.find((s) => s.kind === "device");
	const links = sources.filter((s) => s.kind === "link");
	const aiOn = privacy.data?.aiUsesCalendar;

	function syncPhone() {
		setError(null);
		setDenied(false);
		phoneSync.mutate(undefined, {
			onError: (e) =>
				e instanceof CalendarDenied
					? setDenied(true)
					: setError(errorText(e, LATER)),
		});
	}

	function sendLink(url: string) {
		addLink.mutate(url, {
			onSuccess: () => setLink(""),
			onError: (e) => setLinkError(errorText(e, LATER)),
		});
	}

	function connectPhone() {
		if (asksCalendarAi(sources.length)) {
			setError(null);
			setAsking({ what: "phone" });
		} else syncPhone();
	}

	function submitLink() {
		const checked = checkCalendarLink(link);
		if ("error" in checked) {
			setLinkError(checked.error);
			return;
		}
		setLinkError(null);
		if (asksCalendarAi(sources.length))
			setAsking({ what: "link", url: checked.url });
		else sendLink(checked.url);
	}

	/**
	 * Saves the choice before anything is connected, so a failed save never
	 * leaves the AI reading titles against it (as onboarding does).
	 */
	async function choose(choice: CalendarAiChoice) {
		if (!asking || choosing) return;
		setChoosing(choice);
		try {
			await saveSettings.mutateAsync(calendarAiSetting(choice));
		} catch {
			setChoosing(null);
			setError(LATER);
			return;
		}
		setChoosing(null);
		setAsking(null);
		if (asking.what === "phone") syncPhone();
		else sendLink(asking.url);
	}

	function removeRow(s: CalendarSource, title: string) {
		return remove.isPending && remove.variables === s.id ? undefined : (
			<RowAction
				label="Remove"
				accessibilityLabel={`Remove ${title}`}
				onPress={() => remove.mutate(s.id)}
			/>
		);
	}

	if (asking)
		return (
			<Sheet
				icon="calendar"
				title="Calendar"
				status={calendarDetail(sources)}
				on={sources.length > 0}
				about={calendarAiExplain}
			>
				<Button
					label={calendarAiCopy.connectWithAi}
					onPress={() => choose("ai")}
					loading={choosing === "ai"}
					disabled={choosing === "plain"}
				/>
				<Text variant="body" tone="muted">
					{calendarAiCopy.benefit}
				</Text>
				<Group>
					<GroupRow
						icon="calendar"
						title={calendarAiCopy.connectPlain}
						onPress={() => choose("plain")}
						busy={choosing === "plain"}
					/>
					<GroupRow
						icon="xmark"
						title="Not now"
						onPress={() => setAsking(null)}
					/>
				</Group>
				<SheetNote text={error} error />
			</Sheet>
		);

	return (
		<Sheet
			icon="calendar"
			title="Calendar"
			status={calendarDetail(sources)}
			on={sources.length > 0}
			about={aiOn === undefined ? ABOUT : `${ABOUT} ${calendarAiState(aiOn)}`}
		>
			<Group>
				{phone ? (
					<GroupRow
						tile={{ name: "iphone", on: true }}
						title="This phone's calendar"
						detail={eventsLine(phone)}
						busy={remove.isPending && remove.variables === phone.id}
						trailing={removeRow(phone, "this phone's calendar")}
					/>
				) : null}
				{links.map((s) => (
					<GroupRow
						key={s.id}
						tile={{ name: "link", on: true }}
						title={s.label}
						detail={eventsLine(s)}
						busy={remove.isPending && remove.variables === s.id}
						trailing={removeRow(s, s.label)}
					/>
				))}
				{denied ? (
					<GroupRow
						icon="gear"
						title="Open Settings"
						detail="Calendar access is off. Turn it on, or add a link below."
						onPress={() => Linking.openSettings().catch(() => {})}
					/>
				) : (
					<GroupRow
						icon={phone ? "arrow.clockwise" : "plus"}
						title={
							phone
								? "Update this phone's calendar"
								: "Connect this phone's calendar"
						}
						onPress={connectPhone}
						busy={phoneSync.isPending}
					/>
				)}
			</Group>

			<Field
				label="Add a calendar link"
				placeholder="Private iCal link, https://…"
				value={link}
				onChangeText={setLink}
				autoCapitalize="none"
				autoCorrect={false}
				keyboardType="url"
				returnKeyType="done"
				onSubmitEditing={submitLink}
				error={linkError ?? undefined}
			/>
			{link.trim() ? (
				<Group>
					<GroupRow
						icon="plus"
						title="Add this link"
						onPress={submitLink}
						busy={addLink.isPending}
					/>
				</Group>
			) : null}
			<Group>
				<GroupRow
					icon="hand.raised"
					title="Change this in Privacy"
					detail="Turn the AI on or off for your calendar."
					chevron
					onPress={() => router.dismissTo("/settings")}
				/>
			</Group>
			<SheetNote text={error} error />
			{/* #239: what the calendar gave, with the patterns found with it. */}
			{calendarGift && sources.length ? (
				<Gift gift={calendarGift} title={false} />
			) : null}
		</Sheet>
	);
}
