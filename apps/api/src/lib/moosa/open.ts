import type { Position } from "./alternatives";
import { speakLater } from "./speak";

export const OPEN_COOLDOWN_MS = 30 * 60_000;

const lastCheck = new Map<string, number>();

/**
 * At most one check per user every 30 minutes, started by `POST /moosa/open`.
 * `position` (#147) is only passed on to the place pick, never stored.
 */
export function nudgeOnOpen(
	userId: string,
	now = Date.now(),
	run: (userId: string, position: Position | null) => void = (id, position) =>
		speakLater(id, { type: "open" }, undefined, undefined, { position }),
	position: Position | null = null,
): boolean {
	const last = lastCheck.get(userId);
	if (last !== undefined && now - last < OPEN_COOLDOWN_MS) return false;
	lastCheck.set(userId, now);
	run(userId, position);
	return true;
}
