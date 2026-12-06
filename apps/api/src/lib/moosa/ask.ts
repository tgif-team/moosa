import {
	and,
	db,
	eq,
	reviewCache,
	sql,
	transactionFlags,
	transactions,
} from "@moosa/db";
import {
	categoryWords,
	type DailyReview,
	type Goal,
	MOOSA_QUESTION_MAX,
	MOOSA_SENDER_ID,
	type MoosaAnswer,
	type MoosaAnswerReason,
	type MoosaCard,
	type MoosaViewing,
	moosaAnswerSchema,
	moosaProposalSchema,
	parseMoosaCard,
	parseUserMessage,
	type ReviewRangeItem,
} from "@moosa/shared";
import { dayFeels } from "../checkin";
import { mainCurrency } from "../days/build";
import { compareDays } from "../days/compare";
import { type WeekdayLine, weekdayProfile } from "../days/profile";
import { confirmedHabits } from "../habits/store";
import { FIXED_CATEGORIES } from "../import/normalise";
import { localDay } from "../import/values";
import type { chatWithTools } from "../llm";
import { budgetFor, budgetForAi } from "../money/budget";
import { sharesOf, yourPart } from "../money/splits";
import { hiddenKeys, maskPeople } from "../money/store";
import { usesOf } from "../patterns/explain";
import { dbPatternStore } from "../patterns/store";
import { getUserGoals } from "../pause/goals";
import { CHAT_CONTEXT_WINDOW_DAYS } from "../purchase-context/rules";
import { defaultReviewDate, todayIn } from "../review/dates";
import { BANNED_WORDS, insightInput, numbersIn } from "../review/insight";
import { loadRawWindow } from "../review/load";
import { getReviewRange } from "../review/service";
import { nextDue } from "../score/checkin";
import { addDays } from "../score/util";
import { aiUsesPurchaseDetails, privacySettings } from "../settings";
import { WHICH_MONEY_IN } from "./act";
import { runAgent } from "./agent";
import { deliverAsMoosa } from "./deliver";
import { loadNow, type NowContext } from "./now";
import { type Lang, languageOf } from "./period";
import {
	loadPurchases,
	loadSaid,
	type PackPurchase,
	type PurchaseRow,
	packPurchase,
	purchaseTitle,
	recentFor,
} from "./purchases";
import { loadTold, type ToldLine, type ToldLink } from "./told";
import { moreReadTools, moreWriteTools } from "./tools/more";
import { readTools } from "./tools/read";
import type { AnyTool } from "./tools/types";
import { writeTools } from "./tools/write";

export const ASK_LIMIT = 8;
export const ASK_WINDOW_MS = 10 * 60_000;
/** The stored answer's own limit (moosaAnswerSchema). */
const MAX_ANSWER_CHARS = 1200;

export const ASK_BUSY =
	"That's a lot of questions at once. Give me a few minutes.";
export const ASK_TOO_LONG = "That's a long one. Can you ask it in a sentence?";
export const ASK_AI_OFF =
	'I can only answer while "Let the AI read your purchase details" is on in Settings.';
export const ASK_ERROR = "I couldn't reach my brain just now, try again.";

const weekdayFmt = new Intl.DateTimeFormat("en-US", {
	timeZone: "UTC",
	weekday: "long",
});

export type AskPack = {
	now: {
		weekday: NowContext["context"]["weekday"];
		timeOfDay: NowContext["context"]["timeOfDay"];
		hoursBookedToday?: NowContext["context"]["hoursBooked"];
		workoutToday: NowContext["context"]["workoutToday"];
		deadlineSoon?: NowContext["context"]["deadlineWithin48h"];
		longDay?: boolean;
		spentToday: NowContext["spentToday"];
		usuallyNow?: string | null;
		usuallyNowEvidence?: string | null;
	};
	goals: Record<string, string>[];
	yesterday: Record<string, unknown> | null;
	week: {
		day: string;
		date: string;
		score: number | null;
		tier: string | null;
		feel?: string;
		tags?: string[];
	}[];
	habits: string[];
	today: TodayFacts;
	recent: PackPurchase[];
	patterns: PatternLine[];
	told: ToldLine[];
	/** #199: the month in numbers (budget, spent, payday); never a payer's name. */
	money?: ReturnType<typeof budgetForAi>;
	/** #239: the user's days in numbers; only with the calendar switch on. */
	days?: DaysFacts;
	/** #236: what the user had open when asking. */
	viewing?: PackViewing;
};

/** Counted from the calendar and purchases (#239). No event titles. */
export type DaysFacts = {
	weekdays: WeekdayLine[];
	comparisons: string[];
};

export type PackViewing = {
	screen: MoosaViewing["screen"];
	/** Display text from the app: never a fact for the guard. */
	label: string;
	/** Ref of the purchase open, resolved from the user's own data. */
	purchase?: string;
	date?: string;
};

type TodayFacts = {
	date: string;
	weekday: string;
	weekAgo: string;
	monthAgo: string;
	thisMonthFrom: string;
	lastMonthFrom: string;
	lastMonthTo: string;
};

type PatternLine = { ref: string; what: string; seen: string; answer: string };

type More = {
	at: Date;
	recent: PackPurchase[];
	patterns: PatternLine[];
	told?: ToldLine[];
	feels?: ReadonlyMap<string, { feel: string; tags: string[] }>;
	money?: ReturnType<typeof budgetForAi>;
	/** False with "Let the AI read your calendar" off. */
	calendar?: boolean;
	days?: DaysFacts | null;
};

function todayFacts(date: string): TodayFacts {
	const thisMonthFrom = `${date.slice(0, 8)}01`;
	const lastMonthTo = addDays(thisMonthFrom, -1);
	return {
		date,
		weekday: weekdayFmt.format(new Date(`${date}T12:00:00Z`)),
		weekAgo: addDays(date, -7),
		monthAgo: addDays(date, -30),
		thisMonthFrom,
		lastMonthFrom: `${lastMonthTo.slice(0, 8)}01`,
		lastMonthTo,
	};
}

const byId = (goals: Goal[]) =>
	[...goals].sort((a, b) => a.id.localeCompare(b.id));

export function buildPack(
	now: NowContext,
	review: DailyReview | null,
	week: ReviewRangeItem[],
	habits: string[],
	goals: Goal[] = [],
	more?: More,
): AskPack {
	const input = review ? insightInput(review) : null;
	const at = more?.at ?? new Date(now.at);
	// What the calendar says, or what is counted by it (similar days are
	// split by long day), stays out with the switch off.
	const calendar = more?.calendar !== false;
	const today = review ? addDays(review.date, 1) : "";
	const inPeriod = (i: number) => {
		const c = review?.goalCheckIns[i];
		return c?.type === "limit" && today <= c.periodEnd;
	};
	return {
		now: {
			weekday: now.context.weekday,
			timeOfDay: now.context.timeOfDay,
			workoutToday: now.context.workoutToday,
			spentToday: now.spentToday,
			...(calendar && {
				hoursBookedToday: now.context.hoursBooked,
				deadlineSoon: now.context.deadlineWithin48h,
				longDay: now.similar.longDay,
				usuallyNow: now.similar.outcome,
				usuallyNowEvidence: now.similar.label,
			}),
		},
		goals: byId(goals).map((g, i) => goalFact(g, `g${i + 1}`, todayIn(at))),
		yesterday: input && {
			...input,
			goalCheckIns: input.goalCheckIns.map((g, i) =>
				g.type === "limit"
					? {
							...g,
							leftInPeriod: Math.max(
								0,
								inPeriod(i)
									? Number(g.cap) - Number(g.spentSoFar)
									: Number(g.cap),
							).toFixed(2),
							...(Number(g.spentSoFar) > Number(g.cap) && {
								overBy: (Number(g.spentSoFar) - Number(g.cap)).toFixed(2),
							}),
						}
					: g,
			),
		},
		week: week.map((d) => ({
			day: weekdayFmt.format(new Date(`${d.date}T12:00:00Z`)),
			date: d.date,
			score: d.score,
			tier: d.tier?.label ?? null,
			...more?.feels?.get(d.date),
		})),
		habits,
		today: todayFacts(todayIn(at)),
		recent: more?.recent ?? [],
		patterns: more?.patterns ?? [],
		told: more?.told ?? [],
		...(more?.money ? { money: more.money } : {}),
		...(calendar && more?.days ? { days: more.days } : {}),
	};
}

function goalFact(g: Goal, ref: string, today: string): Record<string, string> {
	if (g.type === "limit")
		return {
			ref,
			title: g.originalWords,
			type: g.type,
			subject: categoryWords(g.subject),
			cap: g.cap.amount,
			currency: g.cap.currency,
			period: g.period,
		};
	if (g.type === "swap")
		return {
			ref,
			title: g.originalWords,
			type: g.type,
			situation: g.situation,
			avoid: g.avoid,
			prefer: g.prefer,
		};
	return {
		ref,
		title: g.originalWords,
		type: g.type,
		target: g.target.amount,
		currency: g.target.currency,
		by: nextDue(g.by, g.every, today, g.until),
		...(g.every ? { every: g.every } : {}),
		...(g.every && g.until ? { until: g.until } : {}),
	};
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * #197: "100k", "1.5m", "20e" (ezer) as plain numbers, so an amount the user
 * wrote that way may come back as 100 000 Ft.
 */
export function shortAmounts(text: string): string[] {
	return [
		...text.matchAll(
			/(\d+(?:[.,]\d+)?)\s?(k|e|ezer|m|millió|million)(?![a-z])/gi,
		),
	].map((m) => {
		const n = Number((m[1] as string).replace(",", "."));
		const unit = (m[2] as string).toLowerCase();
		return String(Math.round(n * (unit.startsWith("m") ? 1e6 : 1e3)));
	});
}

/** #224 D11: the banned words in Hungarian, matched as word starts (suffixes). */
const HU_BANNED = [
	"szégyen",
	"bűntudat",
	"lusta",
	"kudarc",
	"hülye",
	"felelőtlen",
	"szánalmas",
	"szörnyű",
	"borzalmas",
	"diéta",
	"fogyókúr",
	"kalóri",
	"súly",
	"kövér",
	"sovány",
	"egészséges",
	"egészségtelen",
	"zabál",
];

export function guardAnswer(body: string, allowedFacts: unknown): boolean {
	return guardWhy(body, allowedFacts) === null;
}

/** Null when the answer may go out, else why not. */
export function guardWhy(body: string, allowedFacts: unknown): string | null {
	if (body.trim().length === 0) return "empty";
	if (body.length > MAX_ANSWER_CHARS)
		return `too long: ${body.length} characters, at most ${MAX_ANSWER_CHARS}`;
	const words = body.toLowerCase().match(/\p{L}+/gu) ?? [];
	const set = new Set(words);
	const banned =
		BANNED_WORDS.find((w) => set.has(w)) ??
		HU_BANNED.find((w) => words.some((x) => x.startsWith(w)));
	if (banned) return `banned word: ${banned}`;
	// #197: ISO dates (YYYY-MM-DD) are for the model to read, never to repeat,
	// so their parts are no licence for numbers. Clock times stay allowed: a
	// purchase's time is a fact the user sees too.
	const facts = JSON.stringify(allowedFacts, (k, v) =>
		k === "ref" || (typeof v === "string" && ISO_DATE.test(v)) ? undefined : v,
	);
	const allowed = new Set(
		[...numbersIn(facts), ...shortAmounts(facts)].flatMap((n) => [
			n,
			String(Math.round(Number(n))),
		]),
	);
	const invented = numbersIn(body).find((n) => !allowed.has(n));
	return invented === undefined ? null : `number not in the facts: ${invented}`;
}

export function recentQuestions(
	messages: { senderId: string; time: string; content?: string }[],
	userId: string,
	at: Date,
): number {
	return messages.filter(
		(m) =>
			m.senderId === userId &&
			at.getTime() - Date.parse(m.time) < ASK_WINDOW_MS &&
			(m.content === undefined || !isTap(m.content)),
	).length;
}

function isTap(content: string): boolean {
	const type = parseMoosaCard(content)?.type;
	return type === "confirm" || type === "do" || type === "undo";
}

export type ThreadMessage = {
	seq: number;
	senderId: string;
	time: string;
	content: string;
};
export type HistoryTurn = { from: "user" | "moosa"; text: string };

export const HISTORY_GAP_MS = 30 * 60_000;
export const HISTORY_MAX_TURNS = 10;
export const HISTORY_MAX_CHARS = 4000;

function turnOf(m: ThreadMessage, userId: string): HistoryTurn | null {
	const card = parseMoosaCard(m.content);
	if (m.senderId === userId)
		return isTap(m.content)
			? null
			: { from: "user", text: parseUserMessage(m.content).text };
	if (m.senderId !== MOOSA_SENDER_ID) return null;
	if (card?.type === "proposal") {
		const { action } = card;
		const bare =
			action.type === "split" ||
			action.type === "split_remove" ||
			(action.type === "payment_set" && action.side === "in");
		return {
			from: "moosa",
			text: `${card.body} ${card.title}${card.detail && !bare ? ` (${card.detail})` : ""}`,
		};
	}
	if (card?.type === "result")
		return {
			from: "moosa",
			text: !card.ok
				? card.body
				: card.undid !== undefined
					? "(The user took that change back. Don't propose it again unless they ask.)"
					: `(The user confirmed the card, it is done: ${card.body})`,
		};
	try {
		const a = moosaAnswerSchema.safeParse(JSON.parse(m.content));
		return a.success && !a.data.body.startsWith(WHICH_MONEY_IN)
			? { from: "moosa", text: a.data.body }
			: null;
	} catch {
		return null;
	}
}

export function pickerAsked(
	messages: ThreadMessage[],
	userId: string,
	at: Date,
	beforeSeq?: number,
): string | null {
	const before = messages
		.filter((m) => beforeSeq === undefined || m.seq < beforeSeq)
		.sort((x, y) => y.seq - x.seq);
	const asked = before.find(
		(m) =>
			m.senderId === MOOSA_SENDER_ID &&
			parseMoosaCard(m.content)?.type !== "proposal",
	);
	if (!asked || at.getTime() - Date.parse(asked.time) > HISTORY_GAP_MS)
		return null;
	try {
		const a = moosaAnswerSchema.safeParse(JSON.parse(asked.content));
		if (!a.success || !a.data.body.startsWith(WHICH_MONEY_IN)) return null;
	} catch {
		return null;
	}
	const earlier = before.find(
		(m) => m.senderId === userId && m.seq < asked.seq && !isTap(m.content),
	);
	return earlier ? parseUserMessage(earlier.content).text : null;
}

export function recentHistory(
	messages: ThreadMessage[],
	userId: string,
	at: Date,
	beforeSeq?: number,
	toTurn: (m: ThreadMessage, userId: string) => HistoryTurn | null = turnOf,
	gapMs = HISTORY_GAP_MS,
): HistoryTurn[] {
	const out: HistoryTurn[] = [];
	let chars = 0;
	let newer = at.getTime();
	const sorted = [...messages].sort((x, y) => y.seq - x.seq);
	for (const m of sorted) {
		if (beforeSeq !== undefined && m.seq >= beforeSeq) continue;
		const turn = toTurn(m, userId);
		if (!turn) continue;
		const t = Date.parse(m.time);
		if (newer - t > gapMs) break;
		if (
			out.length >= HISTORY_MAX_TURNS ||
			chars + turn.text.length > HISTORY_MAX_CHARS
		)
			break;
		out.push(turn);
		chars += turn.text.length;
		newer = t;
	}
	const turns = out.reverse();
	const latest = turns.map((t) => t.from).lastIndexOf("moosa");
	return turns.map((t, i) =>
		t.from === "moosa" && i !== latest
			? { ...t, text: t.text.replace(OFFER, "") || t.text }
			: t,
	);
}

const OFFER =
	/\s*(?:(?:Do you )?want me to|Would you like(?: me)? to|Should I|Shall I|Szeretnéd|Akarod|Kéred)[^?.!]*\?\s*$/iu;

export async function fetchThread(
	userId: string,
	roomId?: string,
	limit = 50,
): Promise<ThreadMessage[]> {
	try {
		const { dotwire, inboxRoomId } = await import("../../dotwire");
		const { messages } = await dotwire.getMessages(
			roomId ?? inboxRoomId(userId),
			{
				asUserId: userId,
				limit,
			},
		);
		return messages;
	} catch {
		return [];
	}
}

export type AskRefs = {
	/** settled: a lookup row older than the chat window (#197). */
	purchases: Map<
		string,
		{ id: string; title: string; settled?: boolean; named?: true }
	>;
	goals: Map<string, Goal>;
	patterns: Map<string, { id: string; what: string }>;
	told: Map<string, ToldLink>;
};

export const NO_REFS: AskRefs = {
	purchases: new Map(),
	goals: new Map(),
	patterns: new Map(),
	told: new Map(),
};

export type Loaded = {
	pack: AskPack;
	refs: AskRefs;
	/** False with "Let the AI read your calendar" off. */
	calendar?: boolean;
};

export type AskDeps = {
	thread: (userId: string) => Promise<ThreadMessage[]>;
	aiOn: (userId: string) => Promise<boolean>;
	loadPack: (userId: string, at: Date) => Promise<Loaded>;
	deliver: (userId: string, content: string) => Promise<unknown>;
	/** One purchase of this user's, or null when it isn't theirs or is gone. */
	findPurchase: (
		userId: string,
		transactionId: string,
	) => Promise<ViewedRow | null>;
	tools: () => AnyTool[];
	chat?: typeof chatWithTools;
};

export type ViewedRow = PurchaseRow & { said: PackPurchase["said"] };

export async function findPurchase(
	userId: string,
	transactionId: string,
): Promise<ViewedRow | null> {
	const [row] = await db
		.select({
			id: transactions.id,
			amount: transactions.amount,
			currency: transactions.currency,
			merchantRaw: transactions.merchantRaw,
			merchantName: transactions.merchantName,
			category: transactions.category,
			occurredAt: transactions.occurredAt,
			fixedCost: transactionFlags.fixedCost,
			dateOnly: transactionFlags.dateOnly,
			source: transactions.source,
		})
		.from(transactions)
		.leftJoin(
			transactionFlags,
			eq(transactionFlags.transactionId, transactions.id),
		)
		.where(
			sql`${transactions.id} = ${transactionId} and ${transactions.userId} = ${userId}`,
		)
		.limit(1);
	if (!row) return null;
	// #199: a private person's name never reaches the AI.
	const [masked] = maskPeople(
		yourPart([row], await sharesOf(userId)),
		await hiddenKeys(userId),
	);
	if (!masked) return null;
	const said = await loadSaid(userId, [masked.id]);
	return {
		...masked,
		fixedCost:
			(masked.fixedCost ?? false) ||
			FIXED_CATEGORIES.has(masked.category ?? ""),
		dateOnly: masked.dateOnly ?? false,
		said: said.get(masked.id) ?? null,
	};
}

/**
 * #236: puts what the user had open into the pack. A purchase is resolved
 * from the user's own rows only: one already in recent keeps its ref, another
 * is added to recent and refs with a fresh one; a foreign or missing id is
 * dropped. Returns new pack and refs; the inputs are not changed.
 */
export async function withViewing(
	userId: string,
	viewing: MoosaViewing | null,
	loaded: Loaded,
	at: Date,
	find: AskDeps["findPurchase"],
): Promise<Loaded> {
	if (!viewing) return loaded;
	const out: PackViewing = { screen: viewing.screen, label: viewing.label };
	let { pack, refs } = loaded;
	if (viewing.transactionId) {
		const id = viewing.transactionId;
		const known = [...refs.purchases].find(([, p]) => p.id === id)?.[0];
		if (known) out.purchase = known;
		else {
			let row: ViewedRow | null = null;
			try {
				row = await find(userId, id);
			} catch {
				console.warn("[moosa] viewed purchase not read");
			}
			if (row && row.id === id) {
				const today = todayIn(at);
				const purchases = new Map(refs.purchases);
				const ref = `v${purchases.size + 1}`;
				const open = addDays(today, -(CHAT_CONTEXT_WINDOW_DAYS - 1));
				purchases.set(ref, {
					id,
					title: purchaseTitle(row, today),
					settled: localDay(row.occurredAt) < open,
				});
				refs = { ...refs, purchases };
				pack = {
					...pack,
					recent: [
						...pack.recent,
						{ ref, ...packPurchase(row, today), said: row.said },
					],
				};
				out.purchase = ref;
			}
		}
	}
	if (viewing.date) out.date = viewing.date;
	return { pack: { ...pack, viewing: out }, refs };
}

/** The pack as facts for the guard: the app's label is not one. */
export function factsOf(pack: AskPack): AskPack {
	if (!pack.viewing) return pack;
	const { label: _label, ...viewing } = pack.viewing;
	return { ...pack, viewing: viewing as PackViewing };
}

async function recentOrNone(userId: string, today: string) {
	try {
		const rows = await loadPurchases(
			userId,
			addDays(today, -(CHAT_CONTEXT_WINDOW_DAYS - 1)),
			today,
		);
		return recentFor(
			rows,
			await loadSaid(
				userId,
				rows.map((r) => r.id),
			),
			today,
		);
	} catch {
		console.warn("[moosa] purchases not read");
		return {
			recent: [] as PackPurchase[],
			purchases: new Map<string, { id: string; title: string }>(),
		};
	}
}

async function patternsOrNone(userId: string) {
	try {
		// #197: "Fine for me" hides the pattern it answered, as the score
		// covers only that one; other patterns of the category stay.
		return (await dbPatternStore.list(userId))
			.filter((r) => r.active && r.verdict !== "fine" && r.verdict !== "not_me")
			.sort((a, b) => a.key.localeCompare(b.key))
			.map((r, i) => ({
				ref: `n${i + 1}`,
				id: r.id,
				what: `${categoryWords(r.data.category)} on ${r.data.situation.label}`,
				calendar: usesOf(r.data.situation).includes("calendar"),
				seen: `${r.data.matched} of your last ${r.data.of} ${r.data.situation.label}`,
				answer: r.verdict,
			}));
	} catch {
		console.warn("[moosa] patterns not read");
		return [];
	}
}

/** The days are an extra: Ask Moosa answers without them. */
async function daysFactsOrNone(
	userId: string,
	at: Date,
): Promise<DaysFacts | null> {
	try {
		const today = todayIn(at);
		const raw = await loadRawWindow(userId, today, today);
		if (!raw.events.length) return null;
		const currency = mainCurrency(
			raw.transactions.filter((t) => Number(t.amount) > 0),
		);
		return {
			weekdays: weekdayProfile(raw, at, currency),
			comparisons: compareDays(raw, at).map((c) => c.sentence),
		};
	} catch {
		console.warn("[moosa] days not read");
		return null;
	}
}

export async function loadPack(userId: string, at: Date): Promise<Loaded> {
	const date = defaultReviewDate(at);
	const [now, range, habits, goals, recent, found, money, privacy, days, told] =
		await Promise.all([
			loadNow(userId, at),
			getReviewRange(userId, addDays(date, -6), date),
			confirmedHabits(userId),
			getUserGoals(userId),
			recentOrNone(userId, todayIn(at)),
			patternsOrNone(userId),
			budgetFor(userId, at)
				.then(budgetForAi)
				.catch(() => {
					console.warn("[moosa] budget not read");
					return null;
				}),
			privacySettings(userId),
			daysFactsOrNone(userId, at),
			loadTold(userId, todayIn(at)).catch(() => {
				console.warn("[moosa] told not read");
				return { lines: [], links: new Map<string, ToldLink>() };
			}),
		]);
	const feels = await dayFeels(userId, addDays(date, -6), date).catch(() => {
		console.warn("[moosa] check-ins not read");
		return undefined;
	});
	// #239: a pattern counted from the calendar stays out with the switch off.
	const patterns = privacy.aiUsesCalendar
		? found
		: found.filter((p) => !p.calendar);
	const [row] = await db
		.select({ review: reviewCache.review })
		.from(reviewCache)
		.where(and(eq(reviewCache.userId, userId), eq(reviewCache.date, date)))
		.limit(1);
	const pack = buildPack(
		now,
		row ? (row.review as unknown as DailyReview) : null,
		range.days,
		habits,
		goals,
		{
			at,
			recent: recent.recent,
			patterns: patterns.map(({ ref, what, seen, answer }) => ({
				ref,
				what,
				seen,
				answer,
			})),
			told: told.lines,
			feels,
			money,
			calendar: privacy.aiUsesCalendar,
			days,
		},
	);
	return {
		pack,
		calendar: privacy.aiUsesCalendar,
		refs: {
			purchases: recent.purchases,
			goals: new Map(
				byId(goals).map((g, i): [string, Goal] => [`g${i + 1}`, g]),
			),
			patterns: new Map(
				patterns.map((p): [string, { id: string; what: string }] => [
					p.ref,
					{ id: p.id, what: p.what },
				]),
			),
			told: told.links,
		},
	};
}

const defaults: AskDeps = {
	thread: fetchThread,
	aiOn: aiUsesPurchaseDetails,
	loadPack,
	deliver: deliverAsMoosa,
	findPurchase,
	tools: () => [
		...readTools(),
		...moreReadTools(),
		...writeTools(),
		...moreWriteTools(),
	],
};

export type AskOutcome = {
	body: string;
	reason: MoosaAnswerReason;
	by: "model" | "gate" | "error" | "code";
	steps: number;
	tools: string[];
	suggestions?: string[];
	cards?: MoosaCard[];
	open?: "questions";
};

export const asksUser = (body: string) =>
	/\b(share|send|upload|attach|provide)\b/i.test(body);

/** #224 D11: Moosa's fixed lines in Hungarian (informal te). */
const HU_LINES: Record<string, string> = {
	[ASK_BUSY]: "Ez most egyszerre sok kérdés. Adj pár percet.",
	[ASK_TOO_LONG]: "Ez hosszú lett. Meg tudod kérdezni egy mondatban?",
	[ASK_AI_OFF]:
		'Csak akkor tudok válaszolni, ha a Beállításokban be van kapcsolva a „Let the AI read your purchase details".',
	[ASK_ERROR]: "Most nem sikerült elérnem az agyamat, próbáld újra.",
};

export const inLang = (lang: Lang, line: string): string =>
	lang === "hu" ? (HU_LINES[line] ?? line) : line;

const failed = (lang: Lang, steps = 0, tools: string[] = []): AskOutcome => ({
	body: inLang(lang, ASK_ERROR),
	reason: "unavailable",
	by: "error",
	steps,
	tools,
});

export async function answerFor(
	userId: string,
	question: string,
	d: AskDeps,
	at: Date,
	seq?: number,
	viewing: MoosaViewing | null = null,
): Promise<AskOutcome> {
	const lang = languageOf(question);
	const gate = (line: string, reason: MoosaAnswerReason): AskOutcome => ({
		body: inLang(lang, line),
		reason,
		by: "gate",
		steps: 0,
		tools: [],
	});
	const thread = await d.thread(userId);
	if (recentQuestions(thread, userId, at) > ASK_LIMIT)
		return gate(ASK_BUSY, "busy");
	if (question.length > MOOSA_QUESTION_MAX)
		return gate(ASK_TOO_LONG, "too_long");
	if (!(await d.aiOn(userId))) return gate(ASK_AI_OFF, "ai_off");
	const history = recentHistory(thread, userId, at, seq);
	const earlier = pickerAsked(thread, userId, at, seq);
	const loaded = await d.loadPack(userId, at);
	const { pack, refs } = await withViewing(
		userId,
		viewing,
		loaded,
		at,
		d.findPurchase,
	);
	const out = await runAgent(
		{
			ctx: {
				userId,
				at,
				today: todayIn(at),
				lang,
				calendar: loaded.calendar !== false,
				question,
				...(earlier !== null && { earlier }),
				history,
				pack: factsOf(pack),
				refs: { ...refs, purchases: new Map(refs.purchases) },
			},
			tools: d.tools(),
			context: { language: lang, ...pack },
		},
		{ chat: d.chat },
	);
	const { steps, tools, cards } = out;
	if (out.by === "error") {
		console.warn("[moosa] ask failed", out.why.split(":")[0]);
		return { ...failed(lang, steps, tools), cards };
	}
	if (out.by === "code")
		return {
			body: out.body,
			reason: "clarify",
			by: "code",
			steps,
			tools,
			cards,
		};
	const body = out.body.trim();
	return {
		body,
		reason: body.endsWith("?") ? "clarify" : "answered",
		by: "model",
		steps,
		tools,
		suggestions: out.suggestions
			.filter((s) => s.length > 0 && s.length <= MOOSA_QUESTION_MAX)
			.slice(0, 3),
		cards,
		...(out.open && { open: out.open }),
	};
}

export async function askMoosa(
	userId: string,
	content: string,
	deps: Partial<AskDeps> = {},
	at: Date = new Date(),
	seq?: number,
): Promise<string | null> {
	const d: AskDeps = { ...defaults, ...deps };
	const { text, viewing } = parseUserMessage(content);
	const question = text.trim();
	if (!question) return null;
	const start = Date.now();
	const lang = languageOf(question);
	const asked = seq ?? 0;
	let outcome: AskOutcome;
	try {
		outcome = await answerFor(userId, question, d, at, seq, viewing);
	} catch (e) {
		console.warn("[moosa] ask failed", e instanceof Error ? e.name : "error");
		outcome = failed(lang);
	}
	const answerOf = (o: AskOutcome): MoosaAnswer => ({
		type: "answer",
		body: o.body,
		reason: o.reason,
		...(o.suggestions?.length ? { suggestions: o.suggestions } : {}),
		...(o.open ? { open: o.open } : {}),
	});
	if (
		!moosaAnswerSchema.safeParse(answerOf(outcome)).success ||
		outcome.cards?.some(
			(card) =>
				!moosaProposalSchema.safeParse({ type: "proposal", asked, ...card })
					.success,
		)
	)
		outcome = failed(lang, outcome.steps, outcome.tools);
	const { reason, by, steps, tools } = outcome;
	console.info(
		`[moosa] ask ${reason} by=${by} steps=${steps} tools=${tools.join(",")} ms=${Date.now() - start}`,
	);
	try {
		await d.deliver(userId, JSON.stringify(answerOf(outcome)));
		for (const card of outcome.cards ?? [])
			await d.deliver(
				userId,
				JSON.stringify({ type: "proposal", asked, ...card }),
			);
	} catch {
		console.warn("[moosa] answer undelivered");
	}
	return outcome.body;
}

export function askLater(userId: string, content: string, seq?: number): void {
	void askMoosa(userId, content, {}, new Date(), seq);
}
