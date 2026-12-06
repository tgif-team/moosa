import { db, moosaSuggestionSets } from "@moosa/db";
import { type MoosaViewing, moosaViewingSchema } from "@moosa/shared";
import { Hono } from "hono";
import { auth } from "../auth";
import {
	type Candidate,
	candidatesFor,
	checkedPick,
	SUGGEST_TASK,
	suggestSchema,
} from "../lib/conversations/suggest";
import { askOrNull } from "../lib/llm-seam";
import type { ReportData } from "../lib/moosa/report";
import { loadReportData } from "../lib/moosa/report-load";
import { todayIn } from "../lib/review/dates";
import { addDays } from "../lib/score/util";
import { aiUsesPurchaseDetails } from "../lib/settings";

/**
 * `GET /moosa/suggestions?screen=&label=&date=&transactionId=` (#263, #256):
 * 4 questions for an empty conversation, personal to this user and this
 * screen, each one Moosa can answer from their data, never the same set as
 * last time on this screen. See `lib/conversations/suggest.ts`.
 */

type Last = { keys: string[]; questions: string[] };

export type SuggestDeps = {
	load: (userId: string, from: string, to: string) => Promise<ReportData>;
	aiOn: (userId: string) => Promise<boolean>;
	model: (
		input: Record<string, unknown>,
	) => Promise<{ items: { key: string; question: string }[] } | null>;
	last: (userId: string, screen: string) => Promise<Last | null>;
	remember: (userId: string, screen: string, set: Last) => Promise<void>;
	now: () => Date;
};

const defaults: SuggestDeps = {
	load: (userId, from, to) =>
		loadReportData(userId, from, to, addDays(to, -7), false),
	aiOn: aiUsesPurchaseDetails,
	model: (input) =>
		askOrNull({
			task: SUGGEST_TASK,
			input,
			schema: suggestSchema,
			model: "mistral-small-latest",
			budgetMs: 6_000,
			temperature: 0.7,
		}),
	last: async (userId, screen) => {
		const row = await db.query.moosaSuggestionSets.findFirst({
			where: (s, { and, eq }) =>
				and(eq(s.userId, userId), eq(s.screen, screen)),
		});
		return row ? { keys: row.keys, questions: row.questions } : null;
	},
	remember: async (userId, screen, set) => {
		await db
			.insert(moosaSuggestionSets)
			.values({ userId, screen, ...set, shownAt: new Date() })
			.onConflictDoUpdate({
				target: [moosaSuggestionSets.userId, moosaSuggestionSets.screen],
				set: { ...set, shownAt: new Date() },
			});
	},
	now: () => new Date(),
};

export function viewingOf(q: Record<string, string>): MoosaViewing | null {
	const parsed = moosaViewingSchema.safeParse({
		screen: q.screen,
		label: q.label,
		...(q.date ? { date: q.date } : {}),
		...(q.transactionId ? { transactionId: q.transactionId } : {}),
	});
	return parsed.success ? parsed.data : null;
}

export async function suggestionsFor(
	userId: string,
	viewing: MoosaViewing | null,
	d: SuggestDeps,
): Promise<string[]> {
	const today = todayIn(d.now());
	const data = await d.load(
		userId,
		addDays(`${today.slice(0, 8)}01`, -100),
		today,
	);
	const candidates: Candidate[] = candidatesFor(data, today, viewing);
	if (candidates.length === 0) return [];
	const screen = viewing?.screen ?? "none";
	const last = (await d.last(userId, screen).catch(() => null)) ?? {
		keys: [],
		questions: [],
	};
	const out = (await d.aiOn(userId))
		? await d
				.model({
					screen: viewing
						? { screen: viewing.screen, label: viewing.label }
						: "none",
					candidates: candidates.map(({ key, question, fact, screen: s }) => ({
						key,
						question,
						fact,
						forScreen: Boolean(s),
					})),
					avoid: last.questions,
					language: "en",
				})
				.catch(() => null)
		: null;
	const pick = checkedPick(out, candidates, last.keys, last.questions);
	await d
		.remember(userId, screen, {
			keys: pick.map((p) => p.key),
			questions: pick.map((p) => p.question),
		})
		.catch(() => console.warn("[moosa] suggestions not remembered"));
	return pick.map((p) => p.question);
}

export function moosaSuggestionsRouter(over: Partial<SuggestDeps> = {}) {
	const d: SuggestDeps = { ...defaults, ...over };
	return new Hono().get("/suggestions", async (c) => {
		const session = await auth.api.getSession({ headers: c.req.raw.headers });
		if (!session) return c.json({ error: "Unauthorized" }, 401);
		try {
			const suggestions = await suggestionsFor(
				session.user.id,
				viewingOf(c.req.query()),
				d,
			);
			return c.json({ suggestions });
		} catch {
			console.warn("[moosa] suggestions not read");
			return c.json({ suggestions: [] as string[] });
		}
	});
}

export const moosaSuggestions = moosaSuggestionsRouter();
