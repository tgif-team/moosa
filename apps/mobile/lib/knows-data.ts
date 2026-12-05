import type { KnowsLine } from "@moosa/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { parseResponse } from "hono/client";
import { Alert } from "react-native";
import { api } from "./api";
import { authClient } from "./auth-client";
import { errorText, LATER } from "./connections-data";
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

// `failed` is the alert's title when the change did not save. It is set
// here, not where `mutate` is called, so it still shows if the sheet was
// closed meanwhile. The refetch below puts the true state back.
function useKnowsChange<T>(fn: (input: T) => Promise<unknown>, failed: string) {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: fn,
		onError: (e) => Alert.alert(failed, errorText(e, LATER)),
		onSettled: () => {
			for (const queryKey of [knowsKey, patternsKey, reviewKey]) {
				void queryClient.invalidateQueries({ queryKey });
			}
		},
	});
}

export function useTakeBack() {
	return useKnowsChange(
		(remove: NonNullable<KnowsLine["remove"]>) =>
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
		"Couldn't take that back",
	);
}

export function useAnswerNoticed() {
	return useKnowsChange(
		({ id, answer }: { id: string; answer: "yes" | "no" }) =>
			parseResponse(
				api.api.habits.noticed[":id"].$put({ param: { id }, json: { answer } }),
			),
		"Couldn't save your answer",
	);
}
