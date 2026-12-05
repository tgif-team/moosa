import { useQuery, useQueryClient } from "@tanstack/react-query";
import * as SecureStore from "expo-secure-store";
import { useCallback } from "react";
import { authClient } from "./auth-client";
import { revealStoreKey } from "./reveal";

// Device storage for the last revealed day (see reveal.ts). Every call
// swallows errors: losing the date only means the score counts up once more.

async function readRevealed(userId: string): Promise<string | null> {
	try {
		// Never `undefined`: that is how the screen tells "not asked yet".
		return (await SecureStore.getItemAsync(revealStoreKey(userId))) ?? null;
	} catch {
		return null;
	}
}

async function writeRevealed(userId: string, date: string): Promise<void> {
	try {
		await SecureStore.setItemAsync(revealStoreKey(userId), date);
	} catch {
		// The reveal plays again next time. Nothing else depends on it.
	}
}

/** Forgets the revealed day, so the next look at Yesterday counts up again. */
export async function clearRevealed(userId: string): Promise<void> {
	try {
		await SecureStore.deleteItemAsync(revealStoreKey(userId));
	} catch {
		// Same as above.
	}
}

export const revealKey = ["score-reveal"] as const;

/**
 * The reviewed day this phone last revealed: `undefined` until the phone has
 * answered, then a date or `null`. `markRevealed` updates what the screen
 * sees first and the store after, so one reveal never starts twice.
 */
export function useRevealed() {
	const queryClient = useQueryClient();
	const { data: session } = authClient.useSession();
	const userId = session?.user.id;
	const query = useQuery({
		queryKey: [...revealKey, userId],
		queryFn: () => readRevealed(userId ?? ""),
		enabled: userId !== undefined,
		staleTime: Number.POSITIVE_INFINITY,
	});

	const markRevealed = useCallback(
		(date: string) => {
			if (userId === undefined) return;
			queryClient.setQueryData([...revealKey, userId], date);
			void writeRevealed(userId, date);
		},
		[queryClient, userId],
	);

	return { revealed: query.data, markRevealed };
}
