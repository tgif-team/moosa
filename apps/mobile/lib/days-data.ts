import type {
	CreateDayEvent,
	Day,
	DaysResponse,
	TellDraft,
} from "@moosa/shared";
import { PLAN_DAYS_AHEAD } from "@moosa/shared";
import {
	useInfiniteQuery,
	useMutation,
	useQuery,
	useQueryClient,
} from "@tanstack/react-query";
import { parseResponse } from "hono/client";
import { api } from "./api";
import { authClient } from "./auth-client";
import { shiftDate } from "./days-plan";
import { localDate } from "./display";

// Data for "Your days" (#239, #268). Patterns answers invalidate `daysKey`
// too, so a day's links to its patterns stay true. Everything under
// `daysKey` refreshes after any change to a day (an event, a plan, a told
// sentence), since one change moves the strip, the plan and the insights.
export const daysKey = ["days"] as const;
export const sourceGiftsKey = ["days", "sources"] as const;
const planKey = (date: string) => [...daysKey, "plan", date] as const;
const insightsKey = [...daysKey, "insights"] as const;

/** Days per page of the strip: four weeks, with the week ahead on the first. */
export const DAYS_PAGE = 28;

function useUserId() {
	const { data: session } = authClient.useSession();
	return session?.user.id;
}

/**
 * Every day since the user's data starts, a page at a time (#268): the
 * first page runs from PLAN_DAYS_AHEAD days ahead back four weeks; each
 * older page ends the day before. Newest first across pages.
 */
export function useDays() {
	const userId = useUserId();
	const query = useInfiniteQuery({
		queryKey: [...daysKey, "list", userId],
		initialPageParam: null as string | null,
		queryFn: ({ pageParam }) => {
			const to = pageParam ?? shiftDate(localDate(new Date()), PLAN_DAYS_AHEAD);
			return parseResponse(
				api.api.days.$get({ query: { to, count: String(DAYS_PAGE) } }),
			);
		},
		getNextPageParam: (last: DaysResponse) => {
			const oldest = last.days[last.days.length - 1];
			return last.more && oldest ? shiftDate(oldest.date, -1) : undefined;
		},
		enabled: userId !== undefined,
		retry: 1,
	});
	const pages = query.data?.pages ?? [];
	const first = pages[0];
	const days: Day[] = pages.flatMap((p) => p.days);
	return {
		...query,
		days,
		comparisons: first?.comparisons ?? [],
		calendar: pages.some((p) => p.calendar),
		firstDay: first?.firstDay ?? null,
		loaded: first !== undefined,
	};
}

/** One day's plan: ahead, today, or plan against what happened. */
export function useDayPlan(date: string | null) {
	const userId = useUserId();
	return useQuery({
		queryKey: [...planKey(date ?? ""), userId],
		queryFn: () =>
			parseResponse(
				api.api.days.plan[":date"].$get({ param: { date: date as string } }),
			),
		enabled: userId !== undefined && date !== null,
		retry: 1,
	});
}

/** 2–3 cards on what the user's days do to their money. */
export function useDayInsights() {
	const userId = useUserId();
	return useQuery({
		queryKey: [...insightsKey, userId],
		queryFn: () => parseResponse(api.api.days.insights.$get()),
		enabled: userId !== undefined,
		retry: 1,
	});
}

/** After any change to a day: the strip, the plans and the insights. */
function useRefreshDays() {
	const client = useQueryClient();
	return () => client.invalidateQueries({ queryKey: daysKey });
}

export function useAddDayEvent() {
	const refresh = useRefreshDays();
	return useMutation({
		mutationFn: (body: CreateDayEvent) =>
			parseResponse(api.api.calendar.events.$post({ json: body })),
		onSuccess: refresh,
	});
}

export function useSetPlanItem(date: string) {
	const refresh = useRefreshDays();
	return useMutation({
		mutationFn: (v: { id: string; expected: number | null }) =>
			parseResponse(
				api.api.days.plan[":date"].items[":id"].$patch({
					param: { date, id: v.id },
					json: { expected: v.expected },
				}),
			),
		onSuccess: refresh,
	});
}

export function useRemovePlanItem(date: string) {
	const refresh = useRefreshDays();
	return useMutation({
		mutationFn: (id: string) =>
			parseResponse(
				api.api.days.plan[":date"].items[":id"].$delete({
					param: { date, id },
				}),
			),
		onSuccess: refresh,
	});
}

export function useAddPlanSpend(date: string) {
	const refresh = useRefreshDays();
	return useMutation({
		mutationFn: (v: { title: string; expected: number }) =>
			parseResponse(
				api.api.days.plan[":date"].spend.$post({ param: { date }, json: v }),
			),
		onSuccess: refresh,
	});
}

export function useAnswerSuggestion(date: string) {
	const refresh = useRefreshDays();
	return useMutation({
		mutationFn: (v: { id: string; answer: "accepted" | "skipped" }) =>
			parseResponse(
				api.api.days.plan[":date"].suggestion.$post({
					param: { date },
					json: v,
				}),
			),
		onSuccess: refresh,
	});
}

/** A sentence about a day; Moosa answers with what it read from it. */
export function useTellDay() {
	const refresh = useRefreshDays();
	return useMutation({
		mutationFn: (v: { date: string; words: string }) =>
			parseResponse(api.api.days.tell.$post({ json: v })),
		onSuccess: refresh,
	});
}

/** Saves one draft read from a told sentence: an event or a purchase. */
export function useSaveDraft() {
	const refresh = useRefreshDays();
	const client = useQueryClient();
	return useMutation({
		mutationFn: async (v: { date: string; draft: TellDraft }) => {
			const { date, draft } = v;
			if (draft.type === "event")
				return parseResponse(
					api.api.calendar.events.$post({
						json: {
							date,
							title: draft.title,
							startMin: draft.startMin,
							endMin: draft.startMin === null ? null : draft.endMin,
						},
					}),
				);
			return parseResponse(
				api.api.transactions.$post({
					json: {
						amount: String(draft.amount),
						currency: "HUF",
						what: draft.what,
						...purchaseTime(date, draft.atMin),
					},
				}),
			);
		},
		onSuccess: () => {
			refresh();
			client.invalidateQueries({ queryKey: ["transactions"] });
		},
	});
}

/** A told purchase's time: its minute that day, else noon as date-only. */
export function purchaseTime(
	date: string,
	atMin: number | null,
	now = new Date(),
): { occurredAt: string; dateOnly: boolean } {
	const [y = 1970, m = 1, d = 1] = date.split("-").map(Number);
	const at = new Date(y, m - 1, d, 0, 0, 0, 0);
	at.setMinutes(atMin ?? 12 * 60);
	// Never later than now: a purchase can't be in the future.
	const when = at.getTime() > now.getTime() ? now : at;
	return { occurredAt: when.toISOString(), dateOnly: atMin === null };
}

/** What each connection gave Moosa, for Settings. */
export function useSourceGifts() {
	const userId = useUserId();
	return useQuery({
		queryKey: [...sourceGiftsKey, userId],
		queryFn: () => parseResponse(api.api.days.sources.$get()),
		enabled: userId !== undefined,
		retry: 1,
	});
}

/** "Set this plan": Moosa keeps the plan as it stands, to compare later. */
export function useSetPlan(date: string) {
	const refresh = useRefreshDays();
	return useMutation({
		mutationFn: () =>
			parseResponse(
				api.api.days.plan[":date"].$post({ param: { date }, json: {} }),
			),
		onSuccess: refresh,
	});
}

/** Today and tomorrow in short, for the plan row on Today (#268). */
export function useTodayAndTomorrow() {
	const userId = useUserId();
	const today = localDate(new Date());
	return useQuery({
		queryKey: [...daysKey, "row", today, userId],
		queryFn: () =>
			parseResponse(
				api.api.days.$get({
					query: { to: shiftDate(today, 1), count: "2" },
				}),
			),
		enabled: userId !== undefined,
		retry: 1,
		select: (r) => ({
			today: r.days.find((d) => d.date === today)?.plan ?? null,
			tomorrow:
				r.days.find((d) => d.date === shiftDate(today, 1))?.plan ?? null,
		}),
	});
}
