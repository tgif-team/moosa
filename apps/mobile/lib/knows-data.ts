import type { KnowsLine } from "@moosa/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { parseResponse } from "hono/client";
import { api } from "./api";
import { authClient } from "./auth-client";
import { knowsKey } from "./knows";
import { patternsKey } from "./patterns-data";
import { reviewKey } from "./review";

export function useKnows() {
	const { data: session } = authClient.useSession();
	const userId = session?.user.id;
	return useQuery({
		queryKey: [...knowsKey, userId],
		queryFn: () => parseResponse(api.api.profile.knows.$get()),
		enabled: userId !== undefined,
		retry: 1,
	});
}

function useKnowsChange<T>(fn: (input: T) => Promise<unknown>) {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: fn,
		onSettled: () => {
			for (const queryKey of [knowsKey, patternsKey, reviewKey]) {
				void queryClient.invalidateQueries({ queryKey });
			}
		},
	});
}

export function useTakeBack() {
	return useKnowsChange((remove: NonNullable<KnowsLine["remove"]>) =>
		remove.type === "habit"
			? parseResponse(
					api.api.habits.noticed[":id"].$put({
						param: { id: remove.id },
						json: { answer: "no" },
					}),
				)
			: remove.type === "person"
				? parseResponse(
						api.api.money.people[":key"].$delete({
							param: { key: remove.key },
							query: { direction: remove.direction },
						}),
					)
				: parseResponse(
						api.api.patterns[":id"].verdict.$delete({
							param: { id: remove.id },
						}),
					),
	);
}

export function useAnswerNoticed() {
	return useKnowsChange(
		({ id, answer }: { id: string; answer: "yes" | "no" }) =>
			parseResponse(
				api.api.habits.noticed[":id"].$put({ param: { id }, json: { answer } }),
			),
	);
}
