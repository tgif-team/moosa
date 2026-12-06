import type { CreateTrip, Trip, TripLineKey } from "@moosa/shared";
import {
	type QueryClient,
	useMutation,
	useQuery,
	useQueryClient,
} from "@tanstack/react-query";
import { parseResponse } from "hono/client";
import { api } from "./api";
import { authClient } from "./auth-client";
import { daysKey } from "./days-data";
import { goalsKey } from "./goals";
import { moneyKey } from "./money";

// Trips and buckets (#269). A bucket is a saving goal, so a change to a trip
// moves the goals, safe to spend (under `moneyKey`) and Your days too.
export const tripsKey = ["trips"] as const;
const listKey = [...tripsKey, "list"] as const;
const oneKey = (id: string, userId: string | undefined) =>
	[...tripsKey, "one", id, userId] as const;

const useUserId = () => authClient.useSession().data?.user.id;

const FALLBACK = "That didn't save. Check your connection and try again.";

/** The API's own words for a failed request ("This trip is gone."). */
export function tripError(error: unknown): string | null {
	if (!error) return null;
	const said = (error as { detail?: { data?: { error?: unknown } } }).detail
		?.data?.error;
	return typeof said === "string" && said ? said : FALLBACK;
}

export function useTrips() {
	const userId = useUserId();
	return useQuery({
		queryKey: [...listKey, userId],
		queryFn: async () => (await parseResponse(api.api.trips.$get())).trips,
		enabled: userId !== undefined,
		retry: 1,
		staleTime: 60_000,
	});
}

export function useTrip(id: string | undefined) {
	const userId = useUserId();
	return useQuery({
		queryKey: oneKey(id ?? "", userId),
		queryFn: () =>
			parseResponse(api.api.trips[":id"].$get({ param: { id: id as string } })),
		enabled: userId !== undefined && !!id,
		retry: 1,
	});
}

/** Everything a trip touches, after a change to it. */
function refreshAround(client: QueryClient) {
	for (const queryKey of [listKey, daysKey, goalsKey, moneyKey])
		void client.invalidateQueries({ queryKey });
}

/** Mutations on one trip: the answer replaces it in the cache. */
function useTripMutation<V>(
	id: string,
	run: (v: V) => Promise<Trip>,
	optimistic?: (trip: Trip, v: V) => Trip,
) {
	const client = useQueryClient();
	const key = oneKey(id, useUserId());
	return useMutation({
		mutationFn: run,
		onMutate: async (v: V) => {
			if (!optimistic) return { before: undefined };
			await client.cancelQueries({ queryKey: key });
			const before = client.getQueryData<Trip>(key);
			if (before) client.setQueryData(key, optimistic(before, v));
			return { before };
		},
		onError: (_e, _v, ctx) => {
			if (ctx?.before) client.setQueryData(key, ctx.before);
		},
		onSuccess: (trip) => {
			client.setQueryData(key, trip);
			refreshAround(client);
		},
	});
}

export function useCreateTrip() {
	const client = useQueryClient();
	const userId = useUserId();
	return useMutation({
		mutationFn: (body: CreateTrip) =>
			parseResponse(api.api.trips.$post({ json: body })),
		onSuccess: (trip) => {
			client.setQueryData(oneKey(trip.id, userId), trip);
			refreshAround(client);
		},
	});
}

export function useSetTripLine(id: string) {
	return useTripMutation(
		id,
		(v: { key: TripLineKey; amount: number }) =>
			parseResponse(
				api.api.trips[":id"].lines[":key"].$patch({
					param: { id, key: v.key },
					json: { amount: v.amount },
				}),
			),
		(trip, v) => {
			const lines = trip.lines.map((l) =>
				l.key === v.key
					? { ...l, amount: v.amount, basis: null, edited: true }
					: l,
			);
			return {
				...trip,
				lines,
				forecast: lines.reduce((sum, l) => sum + l.amount, 0),
			};
		},
	);
}

export function useStartBucket(id: string) {
	return useTripMutation(id, () =>
		parseResponse(api.api.trips[":id"].bucket.$post({ param: { id } })),
	);
}

export function usePutAside(id: string) {
	return useTripMutation(
		id,
		(amount: number) =>
			parseResponse(
				api.api.trips[":id"].aside.$post({ param: { id }, json: { amount } }),
			),
		(trip, amount) =>
			trip.bucket
				? {
						...trip,
						bucket: { ...trip.bucket, putAside: trip.bucket.putAside + amount },
					}
				: trip,
	);
}

export function useAnswerTripMatch(id: string) {
	return useTripMutation(
		id,
		(v: { transactionId: string; answer: "in" | "out" }) =>
			parseResponse(
				api.api.trips[":id"].match.$post({ param: { id }, json: v }),
			),
		(trip, v) => {
			const asked = trip.asks.find((a) => a.id === v.transactionId);
			const out = (p: { id: string }) => p.id !== v.transactionId;
			const purchases =
				v.answer === "in" && asked
					? [...trip.purchases, { ...asked, auto: false }]
					: trip.purchases.filter(out);
			return {
				...trip,
				asks: trip.asks.filter(out),
				purchases,
				spent: purchases.reduce((sum, p) => sum + p.amount, 0),
			};
		},
	);
}

export function useRemoveTrip(id: string) {
	const client = useQueryClient();
	const userId = useUserId();
	return useMutation({
		mutationFn: () =>
			parseResponse(api.api.trips[":id"].$delete({ param: { id } })),
		onSuccess: () => {
			client.removeQueries({ queryKey: oneKey(id, userId) });
			refreshAround(client);
		},
	});
}
