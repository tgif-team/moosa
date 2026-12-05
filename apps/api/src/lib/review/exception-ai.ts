import { createHash } from "node:crypto";
import { z } from "zod";
import { EXCEPTION_KEYWORDS, exceptionKind } from "./exceptions";

/**
 * AI exception days (issue #65): the AI reads calendar event titles the
 * keyword list (`exceptions.ts`) misses, such as "Anna's 21st", and names
 * the kind of day. Only with the user's `aiUsesCalendar` switch on (Péter,
 * 5 Dec; this replaces the earlier "no calendar titles to the LLM" rule).
 *
 * One call per review load for all undecided titles. Only the decided kind
 * is stored (per event, with a hash of its title), never the title.
 */

export const EXCEPTION_KINDS = Object.keys(EXCEPTION_KEYWORDS) as [
	string,
	...string[],
];

/** At most this many distinct titles go into one call; the rest are asked on a later load. */
export const MAX_AI_TITLES = 80;

export type EventForAi = {
	id: string;
	title: string;
	startsAt: Date;
	kind?: "class" | "deadline" | "all_day";
};

export const titleHash = (title: string) =>
	createHash("sha256").update(title).digest("hex").slice(0, 32);

/**
 * Titles worth asking about: not a Moodle deadline (never a special day),
 * not already caught by the keyword list, not decided before (by hash).
 * One entry per distinct title, nearest to `around` first.
 */
export function exceptionCandidates(
	events: EventForAi[],
	decidedHashes: Set<string>,
	around: Date,
): { title: string; hash: string }[] {
	const sorted = [...events].sort(
		(a, b) =>
			Math.abs(a.startsAt.getTime() - around.getTime()) -
				Math.abs(b.startsAt.getTime() - around.getTime()) ||
			a.title.localeCompare(b.title),
	);
	const out = new Map<string, { title: string; hash: string }>();
	for (const e of sorted) {
		if (e.kind === "deadline" || !e.title.trim()) continue;
		if (exceptionKind(e.title) !== null) continue;
		const hash = titleHash(e.title);
		if (decidedHashes.has(hash) || out.has(hash)) continue;
		out.set(hash, { title: e.title, hash });
		if (out.size >= MAX_AI_TITLES) break;
	}
	return [...out.values()];
}

export const EXCEPTION_TASK = [
	"Classify calendar event titles: does the event make that day a special day with planned extra spending?",
	"Kinds: birthday (someone's birthday or name day, also when written like \"Anna's 21st\"), party, trip (travel, holidays away), concert (concerts, festivals, gigs), wedding, celebration (anniversaries, graduations), none (classes, lectures, work, meetings, exams, deadlines, appointments, training and anything else).",
	"Titles can be English or Hungarian. Return exactly one entry for every ref in the input. When unsure, use none.",
].join("\n");

export const exceptionSchema = z.object({
	events: z.array(
		z.object({
			ref: z.string(),
			kind: z.enum([...EXCEPTION_KINDS, "none"]),
		}),
	),
});

/** Everything the AI sees: the distinct titles under short refs. No times, dates or ids. */
export function exceptionPrompt(candidates: { title: string; hash: string }[]) {
	const refs = new Map<string, string>();
	const titles = candidates.map((c, i) => {
		const ref = `e${i + 1}`;
		refs.set(ref, c.hash);
		return { ref, title: c.title };
	});
	return { input: { titles }, refs };
}

/**
 * Strict reading: a title is decided only by exactly one valid entry for
 * its ref. Others stay undecided (keyword rules), unstored, asked again.
 * Returns title hash → kind ("none" for an ordinary day).
 */
export function readExceptionAnswer(
	refs: Map<string, string>,
	answer: unknown,
): Map<string, string> {
	const out = new Map<string, string>();
	const parsed = exceptionSchema.safeParse(answer);
	if (!parsed.success) return out;
	const count = new Map<string, number>();
	for (const e of parsed.data.events)
		count.set(e.ref, (count.get(e.ref) ?? 0) + 1);
	for (const e of parsed.data.events) {
		const hash = refs.get(e.ref);
		if (hash && count.get(e.ref) === 1) out.set(hash, e.kind);
	}
	return out;
}
