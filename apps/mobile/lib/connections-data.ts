import type { HabitSummary } from "@moosa/shared";
import {
	type QueryClient,
	useMutation,
	useQuery,
	useQueryClient,
} from "@tanstack/react-query";
import * as DocumentPicker from "expo-document-picker";
import { File } from "expo-file-system";
import { parseResponse } from "hono/client";
import { useEffect } from "react";
import { AppState } from "react-native";
import { api } from "./api";
import { authClient } from "./auth-client";
import { daysKey } from "./days-data";
import {
	readGrantedPhoneCalendar,
	readPhoneCalendar,
} from "./onboarding/phone-calendar";
import { pickedFileError } from "./onboarding/purchases";
import { reviewKey } from "./review";
import { transactionsKey } from "./transactions";

// Data for the Connections screen (#53): the bank, calendar sources, the
// statement history and the actions on each. Every change refreshes Today,
// since purchases and day context feed the score.

export const bankKey = ["bank", "connections"] as const;
export const calendarKey = ["calendar", "sources"] as const;
export const historyKey = ["import", "summary"] as const;

function useUserId() {
	const { data: session } = authClient.useSession();
	return session?.user.id;
}

function refreshToday(queryClient: QueryClient) {
	void queryClient.invalidateQueries({ queryKey: reviewKey });
	void queryClient.invalidateQueries({ queryKey: transactionsKey });
	// #239: Your days and what each connection gave change with them.
	void queryClient.invalidateQueries({ queryKey: daysKey });
}

/** A server error's own message when it gave one, else a calm fallback. */
export function errorText(error: unknown, fallback: string): string {
	const detail = (error as { detail?: { data?: unknown } } | null)?.detail
		?.data as { error?: unknown } | undefined;
	return typeof detail?.error === "string" ? detail.error : fallback;
}

export const LATER =
	"Moosa couldn't reach the server. You could try again in a moment.";

// ---- Bank ----

export function useBankConnections() {
	const userId = useUserId();
	return useQuery({
		queryKey: [...bankKey, userId],
		queryFn: () => parseResponse(api.api.bank.connections.$get()),
		enabled: userId !== undefined,
		retry: 1,
	});
}

export function useBankSync() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (id: string) =>
			parseResponse(
				api.api.bank.connections[":id"].sync.$post({ param: { id } }),
			),
		onSettled: () => {
			refreshToday(queryClient);
			return queryClient.invalidateQueries({ queryKey: bankKey });
		},
	});
}

export function useBankDisconnect() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (id: string) =>
			parseResponse(api.api.bank.connections[":id"].$delete({ param: { id } })),
		onSettled: () => {
			refreshToday(queryClient);
			void queryClient.invalidateQueries({ queryKey: historyKey });
			return queryClient.invalidateQueries({ queryKey: bankKey });
		},
	});
}

/** After a bank login from Settings: the bank, history and Today reload. */
export function useBankConnected() {
	const queryClient = useQueryClient();
	return () => {
		refreshToday(queryClient);
		void queryClient.invalidateQueries({ queryKey: historyKey });
		return queryClient.invalidateQueries({ queryKey: bankKey });
	};
}

// ---- MoosPause ----

export const moosPauseKey = ["moospause"] as const;

/** Is the extension signed in to this account, and its last pause (#142). */
export function useMoosPause() {
	const userId = useUserId();
	return useQuery({
		queryKey: [...moosPauseKey, userId],
		queryFn: () => parseResponse(api.api.moospause.$get()),
		enabled: userId !== undefined,
		retry: 1,
	});
}

// ---- Calendar ----

export function useCalendarSources() {
	const userId = useUserId();
	return useQuery({
		queryKey: [...calendarKey, userId],
		queryFn: () => parseResponse(api.api.calendar.sources.$get()),
		enabled: userId !== undefined,
		retry: 1,
	});
}

function useCalendarChange<T>(fn: (input: T) => Promise<unknown>) {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: fn,
		onSettled: () => {
			refreshToday(queryClient);
			return queryClient.invalidateQueries({ queryKey: calendarKey });
		},
	});
}

export class CalendarDenied extends Error {}

/** Reads this phone's calendar (asking first) and sends it to the server. */
export function usePhoneCalendarSync() {
	return useCalendarChange(async () => {
		const read = await readPhoneCalendar();
		if ("denied" in read) throw new CalendarDenied();
		return parseResponse(
			api.api.calendar["device-sync"].$post({
				json: { events: read.events },
			}),
		);
	});
}

/** The events last sent from this phone, by account, since the app started. */
const lastSent = new Map<string, string>();

/**
 * Sends the phone's calendar again (#275), once when the signed-in app starts
 * and each time it comes back from the background, so events created, moved
 * or deleted on the phone reach Moosa (the server replaces the phone's events
 * on every send). Only for an account that connected the phone's calendar,
 * only with access already granted (it never asks), and only when something
 * changed since the last send. A failure waits for the next time.
 */
export function usePhoneCalendarResync(enabled: boolean) {
	const queryClient = useQueryClient();
	const userId = useUserId();
	useEffect(() => {
		if (!enabled || !userId) return;
		let running = false;
		async function resync(me: string) {
			if (running) return;
			running = true;
			try {
				const { sources } = await queryClient.fetchQuery({
					queryKey: [...calendarKey, me],
					queryFn: () => parseResponse(api.api.calendar.sources.$get()),
				});
				if (!sources.some((s) => s.kind === "device")) return;
				const events = await readGrantedPhoneCalendar();
				if (!events) return;
				const sent = JSON.stringify(events);
				if (lastSent.get(me) === sent) return;
				await parseResponse(
					api.api.calendar["device-sync"].$post({ json: { events } }),
				);
				lastSent.set(me, sent);
				refreshToday(queryClient);
				void queryClient.invalidateQueries({ queryKey: calendarKey });
			} catch (e) {
				if (__DEV__) console.warn("calendar resync:", e);
			} finally {
				running = false;
			}
		}
		void resync(userId);
		// Only after a real trip away (to the Calendar app, say): the
		// permission prompt and Control Center pass through "inactive" only.
		let away = false;
		const sub = AppState.addEventListener("change", (next) => {
			if (next === "background") away = true;
			else if (next === "active" && away) {
				away = false;
				void resync(userId);
			}
		});
		return () => sub.remove();
	}, [enabled, userId, queryClient]);
}

export function useAddCalendarLink() {
	return useCalendarChange((url: string) =>
		parseResponse(api.api.calendar.sources.$post({ json: { url } })),
	);
}

export function useRemoveCalendarSource() {
	return useCalendarChange((id: string) =>
		parseResponse(api.api.calendar.sources[":id"].$delete({ param: { id } })),
	);
}

// ---- Statement history ----

export function useHistory() {
	const userId = useUserId();
	return useQuery({
		queryKey: [...historyKey, userId],
		queryFn: () =>
			parseResponse(api.api.import.summary.$get()) as Promise<HabitSummary>,
		enabled: userId !== undefined,
		retry: 1,
	});
}

const CSV_TYPES = [
	"text/csv",
	"text/comma-separated-values",
	"application/csv",
	"application/vnd.ms-excel",
	"text/plain",
	"public.comma-separated-values-text",
];

export type StatementFile = { name: string; base64: string };

/** Opens the file picker. Null when the user cancelled. */
export async function pickStatement(): Promise<
	StatementFile | { error: string } | null
> {
	let result: DocumentPicker.DocumentPickerResult;
	try {
		result = await DocumentPicker.getDocumentAsync({
			type: CSV_TYPES,
			copyToCacheDirectory: true,
			multiple: false,
		});
	} catch {
		return { error: "The file picker didn't open. You could try again." };
	}
	const asset = result.canceled ? null : result.assets[0];
	if (!asset) return null;
	const problem = pickedFileError(asset);
	if (problem) return { error: problem };
	try {
		return { name: asset.name, base64: await new File(asset.uri).base64() };
	} catch {
		return {
			error: "Moosa couldn't open that file. You could try exporting it again.",
		};
	}
}

/** A dry run shows what was found; the real run saves it. */
export function useImportStatement() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: ({ file, dryRun }: { file: StatementFile; dryRun: boolean }) =>
			parseResponse(
				api.api.import.transactions.$post({
					query: { dryRun: dryRun ? "true" : "false" },
					json: { filename: file.name, contentBase64: file.base64 },
				}),
			),
		onSuccess: (_data, { dryRun }) => {
			if (dryRun) return;
			void queryClient.invalidateQueries({ queryKey: historyKey });
			refreshToday(queryClient);
		},
	});
}
