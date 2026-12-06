/**
 * "Tell Moosa what you did" (#268): the user's sentence about a day is kept
 * in their own words (`day_told`), and the model reads it into drafts the
 * user confirms with one tap: events they did and purchases they made.
 * Nothing is saved from the drafts here; the app saves what the user keeps.
 *
 * People's names are masked before the model sees the sentence. Without the
 * model there are no drafts and the reply says plainly that the sentence
 * was kept.
 */

import { dayTold, db } from "@moosa/db";
import {
	type TellDayResponse,
	type TellDraft,
	tellDraftSchema,
} from "@moosa/shared";
import { z } from "zod";
import { askOrNull, type SeamDeps } from "../llm-seam";
import { BANNED_WORDS, inventedNumber } from "../review/insight";
import { maskNames, peopleNames } from "./people";

export const TELL_TIMEOUT_MS = 8000;
export const TELL_DRAFTS_MAX = 6;
const REPLY_MAX = 140;

/** Said when the model did not read the sentence: never as if it had. */
export const KEPT_REPLY = "Kept. Moosa will use this for the day.";

const TASK = [
	"The user told Moosa, in their own words, what they did on one day (`date`). Read it into drafts for them to confirm.",
	'An "event" is something they did for a while (a class, the gym, dinner out): `title` short (max 6 words, their words), `start` and `end` as 24-hour "HH:MM" when the sentence says them, else null; `amount` null.',
	'A "purchase" is something they paid for: `title` is what it was (max 5 words), `amount` the price as a whole number in `currency` ("1 500 Ft", "1.5k" and "ezerötszáz" are 1500), `start` the time if said, else null; `end` null.',
	"Only what the sentence says happened that day. Never guess an amount or a time: leave a purchase out when it has no price. At most 6 drafts; none is fine.",
	'"someone" stands for a person whose name Moosa hides; keep it as "someone".',
	"Also write `reply`: one short, warm line (max 15 words) back to them about the day. No advice, no judgement, no exclamation marks, no emoji, no numbers.",
	'Return JSON {"reply": "...", "drafts": [{"type": "event" | "purchase", "title": "...", "start": "HH:MM" | null, "end": "HH:MM" | null, "amount": number | null}]}.',
].join("\n");

const modelSchema = z.object({
	reply: z.string(),
	drafts: z.array(
		z.object({
			type: z.enum(["event", "purchase"]),
			title: z.string(),
			start: z.string().nullable(),
			end: z.string().nullable(),
			amount: z.number().nullable(),
		}),
	),
});

type ModelTell = z.infer<typeof modelSchema>;

const WEEKDAYS = [
	"Sunday",
	"Monday",
	"Tuesday",
	"Wednesday",
	"Thursday",
	"Friday",
	"Saturday",
];

const weekday = (date: string) =>
	WEEKDAYS[new Date(`${date}T12:00:00Z`).getUTCDay()] as string;

/** "7:00", "07:00", "7.30" → minutes after midnight; null otherwise. */
export function minutesOf(hhmm: string | null): number | null {
	const m = hhmm?.trim().match(/^(\d{1,2})[:.](\d{2})$/);
	if (!m) return null;
	const [h, min] = [Number(m[1]), Number(m[2])];
	if (h > 24 || min > 59 || (h === 24 && min > 0)) return null;
	return h * 60 + min;
}

const tidy = (s: string, max: number) => {
	const t = s.replace(/\s+/g, " ").trim();
	return t.length <= max ? t : "";
};

/** The model's drafts that hold up: times within the day, amounts above 0, at most 6. */
export function validDrafts(raw: ModelTell["drafts"]): TellDraft[] {
	const out: TellDraft[] = [];
	for (const d of raw) {
		if (out.length >= TELL_DRAFTS_MAX) break;
		const start = minutesOf(d.start);
		// A time the model gave that is no time: the draft is not trusted.
		if (d.start?.trim() && start === null) continue;
		if (d.type === "event" && d.end?.trim() && minutesOf(d.end) === null)
			continue;
		let draft: unknown;
		if (d.type === "event") {
			let end = minutesOf(d.end);
			// "22:00–01:00" runs past midnight.
			if (start !== null && end !== null && end <= start) end += 1440;
			if (start === null && end !== null) continue;
			if (start !== null && start > 1439) continue;
			if (start !== null && end !== null && end - start > 1440) continue;
			draft = {
				type: "event",
				title: tidy(d.title, 80),
				startMin: start,
				endMin: end,
			};
		} else {
			if (d.amount === null || !Number.isFinite(d.amount)) continue;
			const amount = Math.round(d.amount);
			if (amount <= 0) continue;
			draft = {
				type: "purchase",
				what: tidy(d.title, 80),
				amount,
				atMin: start !== null && start <= 1439 ? start : null,
			};
		}
		const parsed = tellDraftSchema.safeParse(draft);
		if (parsed.success) out.push(parsed.data);
	}
	return out;
}

/** The model's reply, or null when it breaks a rule (the plain reply is used then). */
export function guardReply(raw: string, input: unknown): string | null {
	const text = raw.replace(/\s+/g, " ").trim();
	if (!text || text.length > REPLY_MAX || text.includes("!")) return null;
	if (inventedNumber(text, input) !== undefined) return null;
	const lower = text.toLowerCase();
	if (BANNED_WORDS.some((w) => new RegExp(`\\b${w}\\b`).test(lower)))
		return null;
	return text;
}

export type TellDeps = {
	save: (userId: string, date: string, words: string) => Promise<string>;
	names: (userId: string) => Promise<string[]>;
	seam: SeamDeps;
	/** Main currency for amounts; HUF unless told otherwise. */
	currency: (userId: string) => Promise<string>;
};

const defaults: TellDeps = {
	async save(userId, date, words) {
		const [row] = await db
			.insert(dayTold)
			.values({ userId, date, words })
			.returning({ id: dayTold.id });
		if (!row) throw new Error("not kept");
		return row.id;
	},
	names: (userId) =>
		peopleNames(userId).catch(() => {
			// Never send the sentence unmasked: no names read means no model.
			throw new Error("names not read");
		}),
	seam: {},
	currency: async () => "HUF",
};

/** What the model is given: the masked sentence and the day, nothing else. */
export function tellInput(
	date: string,
	words: string,
	names: readonly string[],
	currency: string,
) {
	return {
		date,
		weekday: weekday(date),
		currency,
		words: maskNames(words, names),
	};
}

/** Keeps the sentence, then reads drafts and a reply from it when the model is there. */
export async function tellDay(
	userId: string,
	body: { date: string; words: string },
	overrides: Partial<TellDeps> = {},
): Promise<TellDayResponse> {
	const deps = { ...defaults, ...overrides };
	const id = await deps.save(userId, body.date, body.words);
	const plain = { id, drafts: [], reply: KEPT_REPLY };

	let names: string[];
	try {
		names = await deps.names(userId);
	} catch {
		console.warn("[days] names not read; the sentence stays with Moosa");
		return plain;
	}
	const input = tellInput(
		body.date,
		body.words,
		names,
		await deps.currency(userId).catch(() => "HUF"),
	);
	const out = await askOrNull(
		{
			task: TASK,
			input,
			schema: modelSchema,
			budgetMs: TELL_TIMEOUT_MS,
		},
		deps.seam,
	);
	if (!out) return plain;
	const drafts = validDrafts(out.drafts);
	const reply =
		guardReply(out.reply, input) ??
		(drafts.length ? "Kept. Here is what Moosa read from it." : KEPT_REPLY);
	return { id, drafts, reply };
}

/**
 * What the user told Moosa about their days from `from` to `to` (inclusive,
 * "YYYY-MM-DD"), oldest first, with people's names masked ("someone"), so it
 * can go to the model as it is. For Ask Moosa (#262).
 */
export async function dayToldLines(
	userId: string,
	from: string,
	to: string,
): Promise<{ date: string; words: string }[]> {
	const [rows, names] = await Promise.all([
		db.query.dayTold.findMany({
			columns: { date: true, words: true },
			where: (t, { and, eq, gte, lte }) =>
				and(eq(t.userId, userId), gte(t.date, from), lte(t.date, to)),
			orderBy: (t, { asc }) => [asc(t.date), asc(t.createdAt)],
		}),
		peopleNames(userId),
	]);
	return rows.map((r) => ({ date: r.date, words: maskNames(r.words, names) }));
}
