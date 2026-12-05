import type { OnboardingDraft } from "@moosa/shared";
import { canDraft, GOAL_CHIPS } from "./goals";

// The goal words a signed-out user gives before sign-up (issue #12: let them
// invest before asking for an account). Kept on the device only, as one small
// JSON value, until the signed-in goal step turns them into cards. Pure
// helpers here; the secure-store calls live in pending-store.ts.

/** The secure-store key (letters, digits, ".", "-" and "_" only). */
export const PENDING_GOAL_KEY = "moosa.onboarding.pending_goal";

/** Same cap as the goal step's text field. */
export const MAX_PENDING_TEXT = 1000;

/** Secure store warns above 2048 bytes per value; stay well under it. */
export const MAX_PENDING_BYTES = 2000;

export type PendingGoal = { chips: string[]; text: string };

/** Route param on /register when the user arrives from the goal words. */
export const REGISTER_FROM_GOAL = "goal";

const KNOWN_CHIPS: readonly string[] = GOAL_CHIPS;

/** Known chips only (in the screen's order), text capped. Null when empty. */
export function normalizePending(value: unknown): PendingGoal | null {
	if (!value || typeof value !== "object") return null;
	const v = value as { chips?: unknown; text?: unknown };
	const raw = Array.isArray(v.chips) ? v.chips : [];
	const chips = KNOWN_CHIPS.filter((c) => raw.includes(c));
	const text =
		typeof v.text === "string" ? v.text.slice(0, MAX_PENDING_TEXT) : "";
	if (chips.length === 0 && text.trim() === "") return null;
	return { chips, text };
}

/** What secure store holds. Never throws: anything unreadable counts as none. */
export function parsePending(
	stored: string | null | undefined,
): PendingGoal | null {
	if (!stored) return null;
	try {
		return normalizePending(JSON.parse(stored));
	} catch {
		return null;
	}
}

function utf8Bytes(s: string): number {
	let n = 0;
	for (const ch of s) {
		const code = ch.codePointAt(0) ?? 0;
		n += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
	}
	return n;
}

/**
 * The JSON to store, or null when there is nothing worth keeping (then the
 * key is deleted). Long text in multi-byte letters is shortened from the end
 * until the value fits the byte budget.
 */
export function serializePending(pending: PendingGoal | null): string | null {
	const p = normalizePending(pending);
	if (!p) return null;
	let text = p.text;
	let json = JSON.stringify({ chips: p.chips, text });
	while (utf8Bytes(json) > MAX_PENDING_BYTES && text.length > 0) {
		text = [...text].slice(0, -50).join("");
		json = JSON.stringify({ chips: p.chips, text });
	}
	return json;
}

/**
 * How the signed-in goal step opens. Cards already saved on the server win;
 * otherwise pending words pre-fill the step, and if they are enough to draft
 * from, the draft request starts straight away.
 */
export function goalStart(
	draft: OnboardingDraft,
	pending: PendingGoal | null,
): { chips: string[]; text: string; autoDraft: boolean } {
	if (draft.goalCards.length > 0 || !pending) {
		return { chips: draft.goalChips, text: draft.goalText, autoDraft: false };
	}
	return {
		chips: pending.chips,
		text: pending.text,
		autoDraft: canDraft(pending.chips, pending.text),
	};
}

/**
 * Signed in and past the point where pending words could still be used: the
 * account already has goals, or onboarding already has drafted cards. Clearing
 * then keeps old words from reaching another account on this device.
 */
export function shouldClearPending(state: {
	hasGoals: boolean;
	hasServerCards: boolean;
}): boolean {
	return state.hasGoals || state.hasServerCards;
}

/** Sign-up says it saves the goal only when the user just gave one. */
export function registerCopy(from: string | string[] | undefined): {
	title: string;
	subtitle: string;
} {
	return from === REGISTER_FROM_GOAL
		? {
				title: "Save your goal",
				subtitle: "Create your account so your goal and answers are kept.",
			}
		: {
				title: "Create your account",
				subtitle: "So your goals and answers are saved to your account.",
			};
}
