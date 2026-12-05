import * as SecureStore from "expo-secure-store";
import {
	PENDING_GOAL_KEY,
	type PendingGoal,
	parsePending,
	serializePending,
} from "./pending";

// Device storage for the signed-out goal words (see pending.ts). Every call
// swallows errors: losing these words only means the goal step asks again.

export async function readPendingGoal(): Promise<PendingGoal | null> {
	try {
		return parsePending(await SecureStore.getItemAsync(PENDING_GOAL_KEY));
	} catch {
		return null;
	}
}

export async function writePendingGoal(pending: PendingGoal): Promise<void> {
	const value = serializePending(pending);
	try {
		if (value === null) await SecureStore.deleteItemAsync(PENDING_GOAL_KEY);
		else await SecureStore.setItemAsync(PENDING_GOAL_KEY, value);
	} catch {}
}

export async function clearPendingGoal(): Promise<void> {
	try {
		await SecureStore.deleteItemAsync(PENDING_GOAL_KEY);
	} catch {}
}
