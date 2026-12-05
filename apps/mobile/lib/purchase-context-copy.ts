import type { PurchaseContext, PurchaseContextKind } from "@moosa/shared";

/**
 * Purchase context (#65): the quick answers and their wording. Voice:
 * docs/DESIGN.md (calm, no guilt words, never ties mood to fault). The
 * server decides the points; these are words only.
 */

export const CONTEXT_CHOICES: readonly {
	kind: PurchaseContextKind;
	label: string;
}[] = [
	{ kind: "planned", label: "Planned it" },
	{ kind: "needed", label: "Needed it" },
	{ kind: "rough_day", label: "Rough day" },
	{ kind: "treat", label: "A treat, on purpose" },
	{ kind: "impulse", label: "Just wanted it" },
];

export const NOTE_MAX = 280;

export const contextCopy = {
	cardTitle: "Before your score settles",
	section: "What was going on?",
	notePlaceholder: "Add a few words",
	noteLabel: "Add a few words (optional)",
	saveNote: "Save",
	forNow: "for now",
	saveFailed: "That didn't save. Check your connection and try again.",
	aiPicked: "Moosa picked this from your words. Tap another if it's off.",
	noteOnly: "Your words are saved. Pick an answer too if one fits.",
} as const;

/** The card's one line, for the day being reviewed. */
export function settleLine(dayWord: "yesterday" | "today"): string {
	return `A few purchases pulled ${dayWord} down. What was going on?`;
}

export function kindLabel(kind: PurchaseContextKind): string {
	return CONTEXT_CHOICES.find((c) => c.kind === kind)?.label ?? kind;
}

/** The small line under a saved answer, or null when nothing needs saying. */
export function answerNote(context: PurchaseContext | null): string | null {
	if (!context) return null;
	if (context.kind === null) return contextCopy.noteOnly;
	if (context.decidedBy === "ai") return contextCopy.aiPicked;
	return null;
}

/**
 * What a save sends. The field holds the saved words, so it is sent as it
 * stands (empty clears them). Pass `kind` for a tapped answer, or the
 * user's own earlier answer; without one the server keeps a kind the user
 * picked, or lets the AI read the words.
 */
export function contextBody(
	draftNote: string,
	kind?: PurchaseContextKind,
): { kind?: PurchaseContextKind; note: string | null } {
	const note = draftNote.trim() || null;
	return kind ? { kind, note } : { note };
}

/** Changed words can be saved; empty words clear a saved answer's note. */
export function canSaveNote(
	draftNote: string,
	saved: PurchaseContext | null,
): boolean {
	const draft = draftNote.trim();
	if (draft === (saved?.note ?? "")) return false;
	return draft.length > 0 || saved !== null;
}
