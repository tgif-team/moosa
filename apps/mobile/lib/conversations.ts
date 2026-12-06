import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { parseResponse } from "hono/client";
import { api } from "./api";
import { authClient } from "./auth-client";
import type { MoosaViewing } from "./moosa-viewing";

// Moosa conversations (#263), each one its own chat room: the list, starting
// one and deleting them. Which one opening Moosa lands in, and the list's
// groups and times, are in ./conversation-list.

export * from "./conversation-list";

export const conversationsKey = ["moosa-conversations"] as const;

export function useConversations() {
	const { data: session } = authClient.useSession();
	return useQuery({
		queryKey: [...conversationsKey, session?.user.id],
		queryFn: () => parseResponse(api.api.chat.conversations.$get()),
		enabled: session?.user.id !== undefined,
	});
}

export function useStartConversation() {
	return useMutation({
		mutationFn: async () =>
			(await parseResponse(api.api.chat.conversations.$post())).id,
	});
}

export function useDeleteConversations() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: deleteConversationsNow,
		onSettled: () =>
			queryClient.invalidateQueries({ queryKey: conversationsKey }),
	});
}

/**
 * #263: personal first questions for an empty conversation, written on the
 * server from this user's data and the screen (never the same set twice).
 * `room` keys the fetch, so every new conversation gets a fresh set. Until it
 * answers (or if it fails) the ready-made starters stand in.
 */
export function usePersonalSuggestions(
	viewing: MoosaViewing | null,
	room: string | null,
	enabled: boolean,
) {
	const query: Record<string, string> = {};
	if (viewing) {
		query.screen = viewing.screen;
		query.label = viewing.label;
		if (viewing.date) query.date = viewing.date;
		if (viewing.transactionId) query.transactionId = viewing.transactionId;
	}
	return useQuery({
		queryKey: ["moosa-suggestions", room, JSON.stringify(query)],
		queryFn: async () =>
			(await parseResponse(api.api.moosa.suggestions.$get({ query })))
				.suggestions,
		enabled: enabled && room !== null,
		staleTime: Number.POSITIVE_INFINITY,
		gcTime: 10 * 60_000,
		retry: 1,
	});
}

/** Deletes on the server now; also used when the sheet closes mid-Undo. */
export async function deleteConversationsNow(
	ids: string[] | "all",
): Promise<void> {
	if (ids === "all") {
		await parseResponse(api.api.chat.conversations.$delete());
		return;
	}
	await Promise.all(
		ids.map((id) =>
			parseResponse(
				api.api.chat.conversations[":id"].$delete({ param: { id } }),
			),
		),
	);
}
