import {
	type Goal,
	PURCHASE_CONTEXT_KINDS,
	type PurchaseContextKind,
} from "@moosa/shared";
import { z } from "zod";
import { askOrNull, type SeamDeps } from "../llm-seam";
import { todayIn } from "../review/dates";
import { REVIEW_TIME_ZONE } from "../review/load";
import { addDays, localParts } from "../score/util";

/**
 * Purchase context (#65). See docs/SCORE.md "Purchase context". "Ask
 * Moosa" (#70) writes through `savePurchaseContext` with source "chat";
 * the check-in mood (#66) is a future input to rough_day.
 */

/** Today and yesterday, Europe/Budapest. Older purchases have settled. */
export const CONTEXT_WINDOW_DAYS = 2;

export const CHAT_CONTEXT_WINDOW_DAYS = 7;

/** "Teach me later" (the deck, Money): any purchase up to this old (matches the Money period cap). */
export const LATER_CONTEXT_WINDOW_DAYS = 92;

export const LATER_CONTEXT_CLOSED_MESSAGE =
	"That purchase is too old to add context to.";

/** A day settles once the day after it has fully passed (see review/settle.ts). */
export const dayIsSettled = (day: string, now: Date) =>
	todayIn(now) > addDays(day, 1);

export const CONTEXT_CLOSED_MESSAGE =
	"This purchase has settled. You can add context to purchases from today and yesterday.";

export const CHAT_CONTEXT_CLOSED_MESSAGE =
	"That purchase has settled. I can add context to purchases from the last 7 days.";

const localDay = (d: Date) =>
	localParts(d.toISOString(), REVIEW_TIME_ZONE).date;

/** Whether a purchase can still be given context. */
export function contextOpen(
	occurredAt: Date,
	now: Date,
	days = CONTEXT_WINDOW_DAYS,
): boolean {
	const day = localDay(occurredAt);
	const today = todayIn(now);
	return day <= today && day > addDays(today, -days);
}

/** What the AI sees to turn a note into a kind. Never calendar titles. */
export type NoteClassifyInput = {
	note: string;
	purchase: {
		merchant: string;
		amount: string;
		currency: string;
		category: string | null;
	};
	/** Kinds of the purchase day's calendar events: class, deadline, all_day. */
	calendarKinds: string[];
	/** The user's goals in their own words. */
	goals: string[];
};

/** Returns the closest kind, or null to keep the note without one. */
export type NoteClassifier = (
	input: NoteClassifyInput,
) => Promise<PurchaseContextKind | null>;

export const noteKindSchema = z.object({
	kind: z.enum([...PURCHASE_CONTEXT_KINDS, "unclear"]),
});

export const NOTE_KIND_TASK = [
	"A user wrote a short note about why they made one purchase. Pick the closest kind.",
	"Input: note (the user's words), purchase (merchant, amount, currency, category), calendarKinds (what kinds of events the day had: class, deadline, all_day), goals (the user's money goals in their own words).",
	"kind: planned (decided in advance), needed (a necessity), rough_day (a hard or stressful day, comfort), treat (a deliberate treat or reward), impulse (wanted it in the moment, unplanned), or unclear when the note does not say.",
	"Read only the note for the reason; the other fields are background. When in doubt, answer unclear.",
].join("\n");

export const NOTE_KIND_TIMEOUT_MS = 5000;

/** The real classifier, on the shared Mistral client. Null on any miss. */
export function makeNoteClassifier(
	deps: SeamDeps = {},
	timeoutMs = NOTE_KIND_TIMEOUT_MS,
): NoteClassifier {
	return async (input) => {
		const controller = new AbortController();
		let timer: ReturnType<typeof setTimeout> | undefined;
		const timeout = new Promise<null>((resolve) => {
			timer = setTimeout(() => {
				controller.abort();
				resolve(null);
			}, timeoutMs);
		});
		try {
			const out = await Promise.race([
				askOrNull(
					{
						task: NOTE_KIND_TASK,
						input,
						schema: noteKindSchema,
						temperature: 0,
					},
					deps,
					controller.signal,
				).catch(() => null),
				timeout,
			]);
			// Code validates the answer: only a known kind is kept.
			const parsed = noteKindSchema.safeParse(out);
			if (!parsed.success || parsed.data.kind === "unclear") return null;
			return parsed.data.kind;
		} finally {
			clearTimeout(timer);
		}
	};
}

export const goalWords = (goals: Goal[]) => goals.map((g) => g.originalWords);
