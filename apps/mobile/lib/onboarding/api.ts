import type {
	ActivitiesResponse,
	BankCompleteResponse,
	BankConnect,
	BankConnectionsResponse,
	BankConnectResponse,
	BankListResponse,
	CreateGoal,
	Goal,
	GoalDrafts,
	HabitSummary,
	ImportResult,
	NoticedHabitAnswer,
	NoticedHabitResponse,
	NoticedHabitsResponse,
	OnboardingState,
	OnboardingUpdate,
	TodayResponse,
} from "@moosa/shared";
import { api } from "../api";
import { authClient } from "../auth-client";
import { API_URL } from "../config";
import type { CalendarSource, DeviceEventInput } from "./calendar";

// Every call the onboarding flow makes. Each returns a result instead of
// throwing, so screens can show a calm message. `status` 0 means the request
// never reached the server.

export type Result<T> =
	| { ok: true; data: T }
	| { ok: false; status: number; body: unknown };

type Res = { ok: boolean; status: number; json(): Promise<unknown> };

async function settle<T>(request: Promise<Res>): Promise<Result<T>> {
	try {
		const res = await request;
		const body = await res.json().catch(() => null);
		return res.ok
			? { ok: true, data: body as T }
			: { ok: false, status: res.status, body };
	} catch {
		return { ok: false, status: 0, body: null };
	}
}

// The calendar API (#40), and the bank and habits routes (#46) while their
// shapes settle, use plain fetch with the same cookie the typed client sends.
// Switch to `api.api.*` once they are on main.
async function raw(path: string, init: RequestInit = {}): Promise<Res> {
	return fetch(`${API_URL}${path}`, {
		...init,
		credentials: "omit",
		headers: {
			"content-type": "application/json",
			Cookie: await authClient.getCookie(),
		},
	});
}

export const onboardingApi = {
	state: () =>
		settle<OnboardingState>(api.api.onboarding.$get() as Promise<Res>),
	save: (json: OnboardingUpdate) =>
		settle<OnboardingState>(api.api.onboarding.$put({ json }) as Promise<Res>),
	complete: () =>
		settle<OnboardingState>(
			api.api.onboarding.complete.$post() as Promise<Res>,
		),

	draftGoals: (text: string) =>
		settle<GoalDrafts | { followUp: string }>(
			api.api.goals.draft.$post({ json: { text } }) as Promise<Res>,
		),
	saveGoal: (json: CreateGoal) =>
		settle<Goal>(api.api.goals.$post({ json }) as Promise<Res>),

	activities: () =>
		settle<ActivitiesResponse>(
			api.api.profile.activities.$get() as Promise<Res>,
		),
	saveActivities: (chips: string[], note: string) =>
		settle<ActivitiesResponse>(
			api.api.profile.activities.$put({
				json: { chips, note },
			}) as Promise<Res>,
		),

	importFile: (filename: string, contentBase64: string, dryRun: boolean) =>
		settle<ImportResult>(
			api.api.import.transactions.$post({
				query: { dryRun: dryRun ? "true" : "false" },
				json: { filename, contentBase64 },
			}) as Promise<Res>,
		),
	importSummary: () =>
		settle<HabitSummary>(api.api.import.summary.$get() as Promise<Res>),

	review: () =>
		settle<TodayResponse>(api.api.review.$get({ query: {} }) as Promise<Res>),

	calendarSources: () =>
		settle<{ sources: CalendarSource[] }>(raw("/api/calendar/sources")),
	syncDeviceCalendar: (events: DeviceEventInput[]) =>
		settle<{ source: CalendarSource }>(
			raw("/api/calendar/device-sync", {
				method: "POST",
				body: JSON.stringify({ events }),
			}),
		),
	addCalendarLink: (url: string) =>
		settle<{ source: CalendarSource }>(
			raw("/api/calendar/sources", {
				method: "POST",
				body: JSON.stringify({ url }),
			}),
		),
	removeCalendarSource: (id: string) =>
		settle<null>(
			raw(`/api/calendar/sources/${encodeURIComponent(id)}`, {
				method: "DELETE",
			}),
		),

	bankConnections: () =>
		settle<BankConnectionsResponse>(raw("/api/bank/connections")),
	banks: (country = "HU") =>
		settle<BankListResponse>(
			raw(`/api/bank/banks?country=${encodeURIComponent(country)}`),
		),
	connectBank: (json: BankConnect) =>
		settle<BankConnectResponse>(
			raw("/api/bank/connect", {
				method: "POST",
				body: JSON.stringify(json),
			}),
		),
	completeBank: (code: string, state: string) =>
		settle<BankCompleteResponse>(
			raw("/api/bank/complete", {
				method: "POST",
				body: JSON.stringify({ code, state }),
			}),
		),
	removeBank: (id: string) =>
		settle<{ ok: true }>(
			raw(`/api/bank/connections/${encodeURIComponent(id)}`, {
				method: "DELETE",
			}),
		),

	noticedHabits: () =>
		settle<NoticedHabitsResponse>(
			raw("/api/habits/noticed", { method: "POST", body: "{}" }),
		),
	answerHabit: (id: string, answer: NoticedHabitAnswer) =>
		settle<NoticedHabitResponse>(
			raw(`/api/habits/noticed/${encodeURIComponent(id)}`, {
				method: "PUT",
				body: JSON.stringify({ answer }),
			}),
		),
};
