import { z } from "zod";

// Titles for the conversations list (#263): 2–5 words, written by the model
// after the first answer and rewritten once if the topic clearly moves on.
// With "Let the AI read your purchase details" off, nothing is sent and the
// title is the first question, trimmed.

export const TITLE_MAX = 40;
const TITLE_WORDS = 6;

export const TITLE_TASK = [
	"Write a short title for a conversation between a user and Moosa, their money companion, the way a chat app lists past conversations.",
	"Input: question (the user's first question, as typed), answer (Moosa's reply) and language (en or hu).",
	"Rules: 2 to 5 words, in the language given, sentence case, no quotes, no emoji, no full stop at the end. Name the topic (a month, a shop, a category, a goal, a day), not the user's feelings. Never write a person's name; say 'a friend' instead. Never invent a number that is not in the input; prefer no number at all.",
	"Good: 'November spending', 'Lidl visits this month', 'Coffee limit check', 'Why Thursday was costly'.",
].join("\n");

export const RETITLE_TASK = [
	"A conversation between a user and Moosa, their money companion, has a title. Decide whether the user's latest question moved to a clearly different topic than the title, and if so write a new title for the conversation as it is now.",
	"Input: title (the current one), question (the latest question), answer (Moosa's reply), language (en or hu).",
	"shifted is true only when the latest question is about a different subject (another month, shop, category, goal or kind of question). A follow-up, a detail or a different angle on the same subject is not a shift.",
	"title: 2 to 5 words, same rules as before: the language given, sentence case, no quotes, no emoji, no full stop, never a person's name, no invented numbers. When shifted is false, repeat the current title.",
].join("\n");

export const titleSchema = z.object({ title: z.string().min(1).max(80) });
export const retitleSchema = z.object({
	shifted: z.boolean(),
	title: z.string().min(1).max(80),
});

/** A model title cleaned up, or null when it doesn't look like one. */
export function cleanTitle(raw: string): string | null {
	const t = raw
		.replace(/[\r\n]+/g, " ")
		.replace(/^["'“”„«»\s]+|["'“”„«»\s]+$/g, "")
		.replace(/[.!。]+$/, "")
		.replace(/\s+/g, " ")
		.trim();
	if (t.length < 2 || t.length > TITLE_MAX) return null;
	if (t.split(" ").length > TITLE_WORDS) return null;
	return t.charAt(0).toUpperCase() + t.slice(1);
}

/** The first question as a title: whole words up to TITLE_MAX, no "?". */
export function fallbackTitle(question: string): string {
	const q = question
		.replace(/\s+/g, " ")
		.trim()
		.replace(/[?!.]+$/, "");
	if (!q) return "New conversation";
	let out = "";
	for (const w of q.split(" ")) {
		const next = out ? `${out} ${w}` : w;
		if (next.length > TITLE_MAX) break;
		out = next;
	}
	const t = out || q.slice(0, TITLE_MAX);
	const cut = t.length < q.length ? `${t}…` : t;
	return cut.charAt(0).toUpperCase() + cut.slice(1);
}
