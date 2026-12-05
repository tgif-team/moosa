import { useMutation, useQueryClient } from "@tanstack/react-query";
import { parseResponse } from "hono/client";
import { api } from "./api";
import { authClient } from "./auth-client";
import { reviewKey } from "./review";
import { clearWeekAnswers } from "./week-store";

// Both wait for the refetch they start, so "pending" ends when the screens
// underneath already show the new state.

/** Sends a fake bank notification. The API turns it into a purchase made now. */
export function useInjectNotification() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (text: string) =>
			parseResponse(api.api.transactions.inject.$post({ json: { text } })),
		onSuccess: () => queryClient.invalidateQueries({ queryKey: reviewKey }),
	});
}

/**
 * Puts the account back to the seeded persona. Purchases, scores, calendar
 * events and workouts are replaced; goals stay.
 */
export function useResetToSeed() {
	const queryClient = useQueryClient();
	const userId = authClient.useSession().data?.user.id;
	return useMutation({
		mutationFn: () => parseResponse(api.api.demo.reset.$post()),
		// Nearly everything on screen came from what was just replaced. The
		// weekly answers go too, so every rehearsal starts clean; they are
		// cleared before the refetch, which covers `weekAnswersKey`, reads them.
		onSuccess: async () => {
			if (userId !== undefined) await clearWeekAnswers(userId);
			return queryClient.invalidateQueries();
		},
	});
}

function lastTuesdayEvening(now = new Date()): string {
	const d = new Date(now);
	d.setDate(d.getDate() - ((d.getDay() + 5) % 7));
	d.setHours(17, 15, 0, 0);
	if (d > now) d.setDate(d.getDate() - 7);
	return d.toISOString();
}

/** Asks the API for a Moosa nudge as if it were the most recent Tuesday 17:15. */
export function useDemoNudge() {
	return useMutation({
		mutationFn: () =>
			parseResponse(
				api.api.demo.nudge.$post({ json: { at: lastTuesdayEvening() } }),
			),
	});
}
