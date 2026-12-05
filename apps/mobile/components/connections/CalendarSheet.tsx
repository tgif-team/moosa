import type { CalendarSource } from "@moosa/shared";
import { useState } from "react";
import { Linking } from "react-native";
import { Field } from "@/components/onboarding/Field";
import { Group, GroupRow, RowAction } from "@/components/ui";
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
import { checkCalendarLink, PAST_DAYS } from "@/lib/onboarding/calendar";
import { Sheet, SheetNote } from "./Sheet";

function eventsLine(source: CalendarSource): string {
	const n = source.eventsStored;
	if (n === 0) return `No events in the last ${PAST_DAYS} days yet`;
	return n === 1 ? "1 event" : `${n} events`;
}

// The phone's calendar and calendar links, as in onboarding's "Connect your
// day" step, with add, update and remove.
export function CalendarSheet() {
	const query = useCalendarSources();
	const phoneSync = usePhoneCalendarSync();
	const addLink = useAddCalendarLink();
	const remove = useRemoveCalendarSource();
	const [denied, setDenied] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [link, setLink] = useState("");
	const [linkError, setLinkError] = useState<string | null>(null);

	const sources = query.data?.sources ?? [];
	const phone = sources.find((s) => s.kind === "device");
	const links = sources.filter((s) => s.kind === "link");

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

	function submitLink() {
		const checked = checkCalendarLink(link);
		if ("error" in checked) {
			setLinkError(checked.error);
			return;
		}
		setLinkError(null);
		addLink.mutate(checked.url, {
			onSuccess: () => setLink(""),
			onError: (e) => setLinkError(errorText(e, LATER)),
		});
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

	return (
		<Sheet
			icon="calendar"
			title="Calendar"
			status={calendarDetail(sources)}
			on={sources.length > 0}
			about="Moosa reads event titles and times, so it can tell what kind of day you had."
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
						detail={phone ? undefined : "Your phone asks for permission first."}
						onPress={syncPhone}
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
			<SheetNote text={error} error />
		</Sheet>
	);
}
