// Asks for calendar access and reads the phone's events. The legacy API is
// used on purpose: expo-calendar's main export is a stub that throws in Expo Go.
import * as Calendar from "expo-calendar/legacy";
import { type DeviceEventInput, syncWindow, toDeviceEvents } from "./calendar";

/** The events in the sync window, from every calendar on the phone. */
async function readEvents(): Promise<DeviceEventInput[]> {
	const calendars = await Calendar.getCalendarsAsync(
		Calendar.EntityTypes.EVENT,
	);
	const { from, to } = syncWindow();
	const events = calendars.length
		? await Calendar.getEventsAsync(
				calendars.map((c) => c.id),
				from,
				to,
			)
		: [];
	return toDeviceEvents(events);
}

/** Asks permission (if needed), then reads the events in the sync window. */
export async function readPhoneCalendar(): Promise<
	{ denied: true } | { events: DeviceEventInput[] }
> {
	const permission = await Calendar.requestCalendarPermissionsAsync();
	if (!permission.granted) return { denied: true };
	return { events: await readEvents() };
}

/** The events in the sync window, or null without access. Never asks (#275). */
export async function readGrantedPhoneCalendar(): Promise<
	DeviceEventInput[] | null
> {
	return (await phoneCalendarGranted()) ? readEvents() : null;
}

/** True when calendar access is already granted (no prompt). */
export async function phoneCalendarGranted(): Promise<boolean> {
	return (await Calendar.getCalendarPermissionsAsync()).granted;
}
