import type { NowContext } from "./now";

export const MAX_NUDGES_PER_DAY = 2;
export const MIN_MATCHED = 3;
export const MIN_SHARE = 0.6;

export type GateReason =
	| "no_goals"
	| "daily_limit"
	| "no_evidence"
	| "marked_fine";

export function nudgeGate(
	now: NowContext,
): { ok: true } | { ok: false; reason: GateReason } {
	if (now.goals.length === 0) return { ok: false, reason: "no_goals" };
	if (now.nudgesToday >= MAX_NUDGES_PER_DAY)
		return { ok: false, reason: "daily_limit" };
	const { matched, of, outcome } = now.similar;
	if (of === 0 || matched < MIN_MATCHED || matched / of < MIN_SHARE)
		return { ok: false, reason: "no_evidence" };
	if (outcome !== null && now.fine?.includes(outcome))
		return { ok: false, reason: "marked_fine" };
	return { ok: true };
}
