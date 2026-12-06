import type { NudgeChoiceInput, Pattern } from "@moosa/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { parseResponse } from "hono/client";
import { api } from "./api";
import { authClient } from "./auth-client";
import { replan } from "./nudge-notifications";
import { patternsKey } from "./patterns-data";
import { isNotFound } from "./transactions";

// Nudges before the decision (#272): the place card "Show me" opens, the
// choice made on it, and the one echo line on Today and the goal. Every
// nudge query starts with this key.
export const nudgesKey = ["nudges"] as const;

function useUserId() {
	const { data: session } = authClient.useSession();
	return session?.user.id;
}

/** The place card for one pattern's window (`at`, ISO), best place first. */
export function useNudgeCard(patternId: string, at?: string) {
	const userId = useUserId();
	return useQuery({
		queryKey: [...nudgesKey, "card", userId, patternId, at ?? null],
		queryFn: () =>
			parseResponse(
				api.api.nudges.card.$get({
					query: { pattern: patternId, ...(at ? { at } : {}) },
				}),
			),
		enabled: userId !== undefined && patternId.length > 0,
		// A pattern that is gone (or set aside) will not come back on a retry.
		retry: (failures, error) => !isNotFound(error) && failures < 1,
	});
}

/**
 * "I'll go here" or "It's fine". The card, the echo and the patterns all
 * change with it, and the notifications are planned again (a "fine" pattern
 * never nudges again).
 */
export function useNudgeChoice() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (json: NudgeChoiceInput) =>
			parseResponse(api.api.nudges.choice.$post({ json })),
		onSuccess: () => {
			void queryClient.invalidateQueries({ queryKey: nudgesKey });
			void queryClient.invalidateQueries({ queryKey: patternsKey });
			void replan();
		},
	});
}

/** Today's choice, said once: "going" until she pays there, then "picked". */
export function useNudgeEcho() {
	const userId = useUserId();
	return useQuery({
		queryKey: [...nudgesKey, "echo", userId],
		queryFn: () => parseResponse(api.api.nudges.echo.$get()),
		enabled: userId !== undefined,
		retry: 1,
	});
}

export { isNotFound };

// The next window of a pattern, worked out on the phone, in Budapest time.

const WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;
const SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
const LONG = [
	"Sunday",
	"Monday",
	"Tuesday",
	"Wednesday",
	"Thursday",
	"Friday",
	"Saturday",
] as const;
const ZONE = "Europe/Budapest";
/** How long before the usual time the nudge comes (the server's LEAD_MIN). */
export const NUDGE_LEAD_MIN = 45;

type Parts = {
	y: number;
	m: number;
	d: number;
	wd: number;
	h: number;
	mi: number;
};

function zoned(date: Date): Parts {
	const f = new Intl.DateTimeFormat("en-GB", {
		timeZone: ZONE,
		year: "numeric",
		month: "2-digit",
		day: "2-digit",
		hour: "2-digit",
		minute: "2-digit",
		weekday: "short",
		hourCycle: "h23",
	});
	const p = Object.fromEntries(
		f.formatToParts(date).map((x) => [x.type, x.value]),
	);
	return {
		y: Number(p.year),
		m: Number(p.month),
		d: Number(p.day),
		wd: SHORT.indexOf(p.weekday as (typeof SHORT)[number]),
		h: Number(p.hour),
		mi: Number(p.minute),
	};
}

/** The instant of a Budapest wall-clock time (corrects for summer time). */
function budapestInstant(
	y: number,
	m: number,
	d: number,
	h: number,
	mi: number,
): Date {
	const guess = Date.UTC(y, m - 1, d, h, mi);
	const seen = zoned(new Date(guess));
	const drift = Date.UTC(seen.y, seen.m - 1, seen.d, seen.h, seen.mi) - guess;
	return new Date(guess - drift);
}

/** The next time the pattern is due (today's still counts until it passes). */
export function nextWindow(
	window: NonNullable<Pattern["window"]>,
	now = new Date(),
): Date {
	const today = zoned(now);
	const [h, mi] = window.time.split(":").map(Number) as [number, number];
	const target = WEEKDAYS.indexOf(window.weekday);
	let ahead = (target - today.wd + 7) % 7;
	const at = (days: number) => {
		const base = new Date(Date.UTC(today.y, today.m - 1, today.d + days));
		return budapestInstant(
			base.getUTCFullYear(),
			base.getUTCMonth() + 1,
			base.getUTCDate(),
			h,
			mi,
		);
	};
	if (ahead === 0 && at(0).getTime() <= now.getTime()) ahead = 7;
	return at(ahead);
}

/** "16:40": the Budapest time `minutes` before `date`. */
export function clockBefore(date: Date, minutes = NUDGE_LEAD_MIN): string {
	const p = zoned(new Date(date.getTime() - minutes * 60_000));
	return `${String(p.h).padStart(2, "0")}:${String(p.mi).padStart(2, "0")}`;
}

/** "Tue" or "Tuesday" for an instant, in Budapest. */
export function weekdayName(date: Date, long = false): string {
	const wd = zoned(date).wd;
	return (long ? LONG : SHORT)[wd] ?? "";
}
