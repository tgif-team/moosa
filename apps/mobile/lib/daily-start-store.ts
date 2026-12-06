import { useQuery, useQueryClient } from "@tanstack/react-query";
import * as SecureStore from "expo-secure-store";
import { useCallback } from "react";
import { authClient } from "./auth-client";

// The last day the daily start (#315) was finished or skipped on this phone.
// Same pattern as reveal-store: every call swallows errors, because losing
// the date only means the flow shows once more.

const storeKey = (userId: string) => `daily-start.${userId}`;

async function read(userId: string): Promise<string | null> {
	try {
		return (await SecureStore.getItemAsync(storeKey(userId))) ?? null;
	} catch {
		return null;
	}
}

/** Forgets the day, so the next open starts the flow again (demo reset). */
export async function clearDailyStart(userId: string): Promise<void> {
	try {
		await SecureStore.deleteItemAsync(storeKey(userId));
	} catch {
		// The flow simply waits for tomorrow.
	}
}

export const dailyStartKey = ["daily-start"] as const;

/**
 * `done`: the date the flow last finished, `undefined` until the phone has
 * answered, `null` for never. `markDone` updates the screen first and the
 * store after, so the flow never opens twice in a row.
 */
export function useDailyStart() {
	const client = useQueryClient();
	const userId = authClient.useSession().data?.user.id;
	const query = useQuery({
		queryKey: [...dailyStartKey, userId],
		queryFn: () => read(userId ?? ""),
		enabled: userId !== undefined,
		staleTime: Number.POSITIVE_INFINITY,
	});
	const markDone = useCallback(
		(date: string) => {
			if (userId === undefined) return;
			client.setQueryData([...dailyStartKey, userId], date);
			void SecureStore.setItemAsync(storeKey(userId), date).catch(() => {});
		},
		[client, userId],
	);
	return { done: query.data, markDone };
}
