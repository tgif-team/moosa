import { speakLater } from "./speak";

export const OPEN_COOLDOWN_MS = 30 * 60_000;

const lastCheck = new Map<string, number>();

export function nudgeOnOpen(
	userId: string,
	now = Date.now(),
	run: (userId: string) => void = (id) => speakLater(id, { type: "open" }),
): boolean {
	const last = lastCheck.get(userId);
	if (last !== undefined && now - last < OPEN_COOLDOWN_MS) return false;
	lastCheck.set(userId, now);
	run(userId);
	return true;
}
