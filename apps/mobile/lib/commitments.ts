import type {
	AnswerCommitment,
	CommitmentState,
	Followup,
} from "@moosa/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { parseResponse } from "hono/client";
import { api } from "./api";
import { authClient } from "./auth-client";

/**
 * Moosa's step on Today, answered (#266): "I'll try it", "Not for me", and
 * the next day's follow-up. Each answer is written into the cached state at
 * once, so the card moves on without waiting for the network.
 */
export const commitmentsKey = ["commitments"] as const;

function useKey(date: string | undefined) {
	const userId = authClient.useSession().data?.user.id;
	return [...commitmentsKey, userId, date] as const;
}

export function useCommitmentState(date: string | undefined) {
	const key = useKey(date);
	return useQuery({
		queryKey: key,
		queryFn: () =>
			parseResponse(
				api.api.commitments.$get({ query: { date: date as string } }),
			),
		enabled: date !== undefined && key[1] !== undefined,
		staleTime: 30_000,
		retry: 1,
	});
}

export function useAnswerStep(date: string | undefined) {
	const client = useQueryClient();
	const key = useKey(date);
	return useMutation({
		mutationFn: (json: AnswerCommitment) =>
			parseResponse(api.api.commitments.$post({ json })),
		onMutate: (json) => {
			client.setQueryData<CommitmentState>(key, (old) =>
				old ? { ...old, answer: json.answer } : old,
			);
		},
		onSuccess: (state) => client.setQueryData(key, state),
	});
}

export function useFollowupActions(date: string | undefined) {
	const client = useQueryClient();
	const key = useKey(date);
	const said = useMutation({
		mutationFn: (v: { id: string; said: "yes" | "not_this_time" }) =>
			parseResponse(
				api.api.commitments[":id"].said.$post({
					param: { id: v.id },
					json: { said: v.said },
				}),
			),
		onSuccess: (followup: Followup) =>
			client.setQueryData<CommitmentState>(key, (old) =>
				old ? { ...old, followup } : old,
			),
	});
	const close = useMutation({
		mutationFn: (id: string) =>
			parseResponse(api.api.commitments[":id"].close.$post({ param: { id } })),
		onMutate: () =>
			client.setQueryData<CommitmentState>(key, (old) =>
				old ? { ...old, followup: null } : old,
			),
	});
	return { said, close };
}
