import { parseResponse } from "hono/client";
import { useEffect } from "react";
import { AppState } from "react-native";
import { api } from "./api";
import { currentPosition } from "./location";

/** Tells the API the app is in front, with the position when allowed (#147). */
async function sayOpen(): Promise<void> {
	try {
		const position = await currentPosition();
		await parseResponse(
			api.api.moosa.open.$post({ json: position ? { position } : {} }),
		);
	} catch {
		// Moosa just doesn't speak up this time.
	}
}

/**
 * Once when the signed-in shell mounts and each time the app comes back to
 * the front, Moosa may speak up (the server keeps a 30-minute cooldown).
 */
export function useMoosaOpen(enabled: boolean) {
	useEffect(() => {
		if (!enabled) return;
		void sayOpen();
		let last = AppState.currentState;
		const sub = AppState.addEventListener("change", (next) => {
			if (next === "active" && last !== "active") void sayOpen();
			last = next;
		});
		return () => sub.remove();
	}, [enabled]);
}
