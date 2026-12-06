// "What was this?" and "Who's this?" (#235): the answers that fit one shop,
// person or payment in, Moosa's best guess among them, and filing the user's
// own words. A private person's name never reaches an AI: only a shop's name
// does (the same rule as `maskPeople`), and only with "Let the AI read your
// purchase details" on.
import { createHash } from "node:crypto";
import { db, teachGuesses } from "@moosa/db";
import {
	type CounterpartyAsk,
	type CounterpartyLabel,
	categoryLabel,
	type Direction,
	type Goal,
	goalOf,
	goalOptionId,
	incomeLabel,
	saysNotKnown,
	TEACH_SHOWN_MAX,
	type TeachAnswer,
	type TeachAsk,
	type TeachGuess,
	type TeachSaved,
	type TeachSubject,
} from "@moosa/shared";
import { isPersonRow } from "../categorise/names";
import { writeAskQuestions } from "../categorise/questions";
import { type SharedAnswer, sharedDetails } from "../categorise/shared";
import { type Answer, decide, type Question } from "../decide";
import type { SeamDeps } from "../llm-seam";
import { getUserGoals } from "../pause/goals";
import { REVIEW_TIME_ZONE } from "../review/load";
import { localParts } from "../score/util";
import { aiUsesPurchaseDetails } from "../settings";
import { splitHint, splitOffers } from "./payment-reads";
import {
	asksFor,
	bankPurchases,
	guessOfKey,
	keyOf,
	labelsOf,
	setLabel,
} from "./store";

/** One payment in the question, newest last. */
export type Payment = { amount: string; currency: string; occurredAt: Date };

// The answers for each kind of question, in the order offered when Moosa
// has nothing better to go on. Everything past the first few waits behind
// "Something else".
const SHOP_CHOICES = [
	"shopping",
	"groceries",
	"restaurant",
	"entertainment",
	"fitness",
	"fast_food",
	"coffee",
	"bars",
	"delivery",
	"transport",
	"subscription",
	"utilities",
	"phone",
] as const;

// Paying a person: what it was for, worded for a person ("Rent or bills",
// not "Rent"). The keys are the spending categories the payment files under.
const PERSON_OUT_LABELS: Record<string, string> = {
	restaurant: "Food or drinks",
	transfer: "Paying them back",
	rent: "Rent or bills",
	entertainment: "Going out or a trip",
	groceries: "Shared groceries",
	transport: "A ride or travel",
	shopping: "Something they bought me",
};
const PERSON_OUT_CHOICES = Object.keys(PERSON_OUT_LABELS);

const IN_PERSON_CHOICES = [
	"paid_back",
	"allowance",
	"gift",
	"salary",
	"scholarship",
	"refund",
	"own_account",
	"other_income",
];
const IN_COMPANY_CHOICES = [
	"salary",
	"refund",
	"scholarship",
	"benefit",
	"student_loan",
	"interest",
	"allowance",
	"paid_back",
	"own_account",
	"other_income",
];

/** What words alone are filed as when nothing fits. */
export const FALLBACK = { in: "other_income", out: "other" } as const;

export function subjectOf(name: string, shared?: SharedAnswer): TeachSubject {
	return isPersonRow({ merchantName: name, merchantRaw: name }, shared)
		? "person"
		: "shop";
}

export function choicesFor(direction: Direction, subject: TeachSubject) {
	if (direction === "in")
		return subject === "person" ? IN_PERSON_CHOICES : IN_COMPANY_CHOICES;
	return subject === "person" ? PERSON_OUT_CHOICES : [...SHOP_CHOICES];
}

export function optionLabel(
	id: string,
	direction: Direction,
	subject: TeachSubject,
	goals: readonly Goal[] = [],
): string {
	const goalId = goalOf(id);
	if (goalId) {
		const goal = goals.find((g) => g.id === goalId);
		return goal ? goalLabel(goal) : "Toward a goal";
	}
	if (direction === "in") return incomeLabel(id);
	if (subject === "person") return PERSON_OUT_LABELS[id] ?? categoryLabel(id);
	return categoryLabel(id);
}

const GOAL_WORDS_MAX = 28;

/** "Toward “Get fitter”": the goal in the user's own words, short. */
export function goalLabel(goal: Goal): string {
	const words = goal.originalWords.trim().replace(/\s+/g, " ");
	const short =
		words.length > GOAL_WORDS_MAX
			? `${words.slice(0, GOAL_WORDS_MAX - 1).trimEnd()}…`
			: words;
	return `Toward “${short}”`;
}

// Below these the guess is not pre-selected; the likeliest answers still
// come first.
export const GUESS_MIN = 0.5;
export const GOAL_MIN = 0.5;
/** A goal this likely is pre-selected over the plain category. */
export const GOAL_PICK_MIN = 0.7;
/** Words filed below this go to "Other", and the card says so. */
export const WORDS_MIN = 0.35;

const DAY_MS = 86_400_000;

/**
 * Pure: Moosa's guess from the payments alone, when a rule is sure. The
 * same amount about a month apart, to a person, is rent; money from someone
 * the user paid shortly before is them paying back.
 */
export function ruleGuess(input: {
	direction: Direction;
	subject: TeachSubject;
	payments: readonly Payment[];
	/** For money in: the user's payments to the same person. */
	paidThem?: readonly Payment[];
}): TeachGuess | null {
	const { direction, subject, payments } = input;
	if (direction === "out" && subject === "person" && payments.length >= 2) {
		const amounts = payments.map((p) => Math.abs(Number(p.amount)));
		const first = amounts[0] ?? 0;
		const same = amounts.every((a) => Math.abs(a - first) <= first * 0.05);
		const times = payments.map((p) => p.occurredAt.getTime()).sort();
		const gaps = times.slice(1).map((t, i) => (t - (times[i] ?? t)) / DAY_MS);
		if (same && gaps.length > 0 && gaps.every((g) => g >= 25 && g <= 35))
			return { id: "rent", reason: "Same amount every month" };
	}
	if (direction === "in" && subject === "person" && input.paidThem?.length) {
		const firstIn = Math.min(...payments.map((p) => p.occurredAt.getTime()));
		const before = input.paidThem.some((p) => {
			const t = p.occurredAt.getTime();
			return t <= firstIn && firstIn - t <= 30 * DAY_MS;
		});
		if (before) return { id: "paid_back", reason: "You paid them just before" };
	}
	return null;
}

/** The model's answer, as option id → probability. */
export type Guessed = {
	categories: Record<string, number>;
	goals: Record<string, number>;
};

/**
 * Pure: the card's answers. The guess first, a goal the shop serves next,
 * then the likeliest (or the user's usual categories), up to four; the
 * rest behind "Something else". A guess is pre-selected only when sure.
 */
export function buildOptions(input: {
	direction: Direction;
	subject: TeachSubject;
	goals: readonly Goal[];
	guessed: Guessed | null;
	rule: TeachGuess | null;
	/** The user's most used categories, most first: the order without a guess. */
	usual?: readonly string[];
	saved?: CounterpartyLabel | null;
}): Pick<TeachAsk, "options" | "more" | "guess"> {
	const { direction, subject, goals, guessed, rule } = input;
	const pool = choicesFor(direction, subject);
	const byChance = guessed
		? [...pool].sort(
				(a, b) =>
					(guessed.categories[b] ?? 0) - (guessed.categories[a] ?? 0) ||
					pool.indexOf(a) - pool.indexOf(b),
			)
		: pool;
	const top = byChance[0];
	const aiGuess: TeachGuess | null =
		guessed && top && (guessed.categories[top] ?? 0) >= GUESS_MIN
			? {
					id: top,
					reason:
						subject === "shop" ? "From the shop's name" : "From the payments",
				}
			: null;
	const goal = Object.entries(guessed?.goals ?? {})
		.filter(([id, p]) => p >= GOAL_MIN && goals.some((g) => g.id === id))
		.sort((a, b) => b[1] - a[1])[0];
	const goalOption = goal ? goalOptionId(goal[0]) : null;
	let guess = rule ?? aiGuess;
	if (goal && goalOption && goal[1] >= GOAL_PICK_MIN)
		guess = { id: goalOption, reason: "Looks like it serves your goal" };
	// A saved answer is what the card starts from when changing it.
	const savedId = input.saved
		? input.saved.goalId
			? goalOptionId(input.saved.goalId)
			: input.saved.category
		: null;
	const usual = (input.usual ?? []).filter((c) => pool.includes(c));
	const order = [
		savedId,
		guess?.id,
		goalOption,
		...(guessed ? byChance : [...usual, ...pool]),
	].filter((id): id is string => Boolean(id));
	const ids = [...new Set(order)].filter(
		(id) => pool.includes(id) || goalOf(id) !== null || id === rule?.id,
	);
	const all = ids.map((id) => ({
		id,
		label: optionLabel(id, direction, subject, goals),
	}));
	return {
		options: all.slice(0, TEACH_SHOWN_MAX),
		more: all.slice(TEACH_SHOWN_MAX),
		guess: savedId ? null : guess,
	};
}

const hash = (value: unknown) =>
	createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, 32);

const partOfDay = (hour: number) =>
	hour < 5
		? "night"
		: hour < 11
			? "morning"
			: hour < 17
				? "afternoon"
				: hour < 22
					? "evening"
					: "night";

/**
 * What the decision model is shown: for a shop its name; for a person or a
 * payment in only amounts, how many and when (never a name). Goals' words
 * only for a shop.
 */
export function modelState(input: {
	direction: Direction;
	subject: TeachSubject;
	name: string;
	payments: readonly Payment[];
	goals: readonly Goal[];
}) {
	const { direction, subject, payments } = input;
	const amounts = payments.map((p) => Math.abs(Number(p.amount)));
	const when = payments.map((p) => {
		const hour = localParts(p.occurredAt.toISOString(), REVIEW_TIME_ZONE).hour;
		return partOfDay(hour);
	});
	return {
		question:
			direction === "in"
				? "Money the user received. What was it?"
				: subject === "shop"
					? "A purchase at a shop the bank didn't name a category for. What kind of shop is it?"
					: "Money the user sent to a private person. What was it for?",
		...(subject === "shop" ? { shop: input.name } : {}),
		...(direction === "in"
			? { from: subject === "person" ? "a private person" : "a company" }
			: {}),
		payments: payments.length,
		currency: payments[0]?.currency ?? null,
		typicalAmount: amounts.length
			? amounts.sort((a, b) => a - b)[Math.floor(amounts.length / 2)]
			: null,
		timesOfDay: [...new Set(when)],
		...(subject === "shop" && direction === "out" && input.goals.length
			? { goals: input.goals.map((g) => g.originalWords) }
			: {}),
	};
}

function categoryQuestion(
	direction: Direction,
	subject: TeachSubject,
	extra: Record<string, string> = {},
): Question {
	const criteria: Record<string, string | null> = {};
	for (const id of choicesFor(direction, subject))
		criteria[id] = optionLabel(id, direction, subject);
	return { type: "choice", criteria: { ...criteria, ...extra } };
}

const goalQuestion = (goals: readonly Goal[]): Question => ({
	type: "choice",
	instructions:
		"Did buying here most likely serve one of the user's goals (for example a sports shop for a fitness goal)? Only when clearly so.",
	criteria: {
		none: "None of these goals",
		...Object.fromEntries(goals.map((g) => [g.id, g.originalWords])),
	},
});

const MISS: Answer = {
	type: "choice",
	choice: "",
	confidence: 0,
	probabilities: {},
};
const probs = (a: Answer | undefined) =>
	a?.type === "choice" && a.choice ? a.probabilities : null;

export type TeachDeps = SeamDeps & {
	decide?: typeof decide;
	aiOn?: (userId: string) => Promise<boolean>;
};

/**
 * The model's guess for one question, decided once and kept. Null with the
 * AI setting off, without a key, or when the model didn't answer.
 */
export async function modelGuess(
	userId: string,
	key: string,
	input: Parameters<typeof modelState>[0],
	deps: TeachDeps = {},
): Promise<Guessed | null> {
	if (!(await (deps.aiOn ?? aiUsesPurchaseDetails)(userId))) return null;
	const state = modelState(input);
	const stateHash = hash(state);
	const kept = await db.query.teachGuesses.findFirst({
		where: (g, { and, eq }) =>
			and(
				eq(g.userId, userId),
				eq(g.key, key),
				eq(g.direction, input.direction),
				eq(g.stateHash, stateHash),
			),
	});
	if (kept) return splitKept(kept.probabilities);
	const withGoals =
		input.subject === "shop" &&
		input.direction === "out" &&
		input.goals.length > 0;
	const questions: Record<string, Question> = {
		category: categoryQuestion(input.direction, input.subject),
		...(withGoals ? { goal: goalQuestion(input.goals) } : {}),
	};
	const answers = await (deps.decide ?? decide)({
		state,
		questions,
		fallback: Object.fromEntries(
			Object.keys(questions).map((q) => [q, MISS]),
		) as never,
	});
	const categories = probs(answers.category);
	if (!categories) return null;
	const goals = probs(answers.goal) ?? {};
	delete goals.none;
	const kept2 = {
		...categories,
		...Object.fromEntries(
			Object.entries(goals).map(([id, p]) => [goalOptionId(id), p]),
		),
	};
	await db
		.insert(teachGuesses)
		.values({
			userId,
			key,
			direction: input.direction,
			stateHash,
			probabilities: kept2,
		})
		.onConflictDoNothing();
	return { categories, goals };
}

function splitKept(all: Record<string, number>): Guessed {
	const categories: Record<string, number> = {};
	const goals: Record<string, number> = {};
	for (const [id, p] of Object.entries(all)) {
		const goal = goalOf(id);
		if (goal) goals[goal] = p;
		else categories[id] = p;
	}
	return { categories, goals };
}

/**
 * Words alone (#235): the decision model files them under the closest
 * answer, with the shop's name for a shop. Unsure: "Other". Null with the
 * AI setting off or without the model, so the words are kept unfiled.
 */
export async function fileWords(
	userId: string,
	input: {
		direction: Direction;
		subject: TeachSubject;
		name: string;
		note: string;
		goals: readonly Goal[];
	},
	deps: TeachDeps = {},
): Promise<string | null> {
	if (!(await (deps.aiOn ?? aiUsesPurchaseDetails)(userId))) return null;
	const { direction, subject } = input;
	const goalExtra =
		direction === "out" && subject === "shop"
			? Object.fromEntries(
					input.goals.map((g) => [
						goalOptionId(g.id),
						`For the goal: ${g.originalWords}`,
					]),
				)
			: {};
	const question = categoryQuestion(direction, subject, {
		...goalExtra,
		[FALLBACK[direction]]: "None of these fit",
	});
	const answers = await (deps.decide ?? decide)({
		state: {
			question:
				"The user described this payment in their own words. Which answer do they mean?",
			words: input.note,
			...(subject === "shop" ? { shop: input.name } : {}),
			direction: direction === "in" ? "money received" : "money paid",
		},
		questions: {
			category: {
				...question,
				instructions: "Pick what the user's words say.",
			},
		},
		fallback: { category: MISS } as never,
	});
	const a = answers.category;
	if (a?.type !== "choice" || !a.choice) return null;
	return a.confidence >= WORDS_MIN ? a.choice : FALLBACK[direction];
}

/** Turns an ask into the card's question, with its answers and guess. */
export async function teachAsk(
	userId: string,
	ask: CounterpartyAsk,
	ctx: {
		payments: readonly Payment[];
		paidThem?: readonly Payment[];
		goals: readonly Goal[];
		usual: readonly string[];
		saved: CounterpartyLabel | null;
		hint?: string | null;
	},
	deps: TeachDeps = {},
): Promise<TeachAsk> {
	const shared = await sharedDetails([ask.key]).catch(() => null);
	const subject = subjectOf(ask.name, shared?.get(ask.key));
	const base = {
		direction: ask.direction,
		subject,
		goals: ctx.goals,
	};
	const rule =
		ruleGuess({
			...base,
			payments: ctx.payments,
			paidThem: ctx.paidThem,
		}) ??
		(ask.guess ? { id: ask.guess.category, reason: ask.guess.why } : null);
	const guessed = await modelGuess(
		userId,
		ask.key,
		{ ...base, name: ask.name, payments: ctx.payments },
		deps,
	).catch(() => null);
	return {
		...ask,
		subject,
		...buildOptions({
			...base,
			guessed,
			rule,
			usual: ctx.usual,
			saved: ctx.saved,
		}),
		saved: ctx.saved,
		hint: ctx.hint ?? null,
		question: null,
	};
}

/** Goals that can carry a purchase (a saving goal has no purchases). */
export async function goalsFor(userId: string): Promise<Goal[]> {
	return (await getUserGoals(userId)).sort((a, b) => a.id.localeCompare(b.id));
}

const labelOf = (
	row:
		| {
				direction: Direction;
				category: string | null;
				note: string | null;
				goalId: string | null;
		  }
		| undefined,
): CounterpartyLabel | null =>
	row && (row.category || row.note)
		? {
				direction: row.direction,
				category: row.category ?? "",
				note: row.note,
				goalId: row.goalId,
			}
		: null;

type Ctx = {
	purchases: Awaited<ReturnType<typeof bankPurchases>>;
	incoming: {
		id: string;
		payerKey: string;
		payerName: string | null;
		amount: string;
		currency: string;
		occurredAt: Date;
	}[];
	goals: Goal[];
	usual: string[];
	labels: Awaited<ReturnType<typeof labelsOf>>;
};

async function loadCtx(userId: string): Promise<Ctx> {
	const [purchases, incoming, goals, labels] = await Promise.all([
		bankPurchases(userId),
		db.query.moneyIn.findMany({ where: (m, { eq }) => eq(m.userId, userId) }),
		goalsFor(userId),
		labelsOf(userId),
	]);
	return {
		purchases,
		incoming,
		goals: goals.filter((g) => g.type !== "save_toward"),
		usual: await usualCategories(userId),
		labels,
	};
}

function paymentsOf(ctx: Ctx, key: string, direction: Direction): Payment[] {
	const rows =
		direction === "out"
			? ctx.purchases.filter((r) => keyOf(r) === key)
			: ctx.incoming.filter((r) => r.payerKey === key);
	return rows
		.map((r) => ({
			amount: r.amount,
			currency: r.currency,
			occurredAt: r.occurredAt,
		}))
		.sort((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime());
}

async function hintsOf(
	userId: string,
	ctx: Ctx,
	now: Date,
): Promise<Map<string, string>> {
	const payerOf = new Map(ctx.incoming.map((r) => [r.id, r.payerKey]));
	const hints = new Map<string, string>();
	const offers = await splitOffers(userId, now).catch(() => []);
	for (const o of offers.sort((a, b) =>
		a.back.occurredAt.localeCompare(b.back.occurredAt),
	)) {
		const key = payerOf.get(o.moneyInId);
		if (key) hints.set(key, splitHint(o));
	}
	return hints;
}

const enrich = (
	userId: string,
	ctx: Ctx,
	ask: CounterpartyAsk,
	hints: ReadonlyMap<string, string>,
	deps: TeachDeps,
) =>
	teachAsk(
		userId,
		ask,
		{
			payments: paymentsOf(ctx, ask.key, ask.direction),
			paidThem:
				ask.direction === "in" ? paymentsOf(ctx, ask.key, "out") : undefined,
			goals: ctx.goals,
			usual: ctx.usual,
			saved: labelOf(ctx.labels.get(`${ask.direction}|${ask.key}`)),
			hint: ask.direction === "in" ? hints.get(ask.key) : null,
		},
		deps,
	);

/** Today's "what was this?" questions, each with its answers and guess. */
export async function teachAsksFor(
	userId: string,
	now = new Date(),
	deps: TeachDeps = {},
): Promise<TeachAsk[]> {
	const asks = await asksFor(userId, now);
	if (!asks.length) return [];
	const ctx = await loadCtx(userId);
	const hints = asks.some((a) => a.direction === "in")
		? await hintsOf(userId, ctx, now)
		: new Map<string, string>();
	const taught = await Promise.all(
		asks.map((a) => enrich(userId, ctx, a, hints, deps)),
	);
	const questions = await writeAskQuestions(userId, taught, deps).catch(
		() => new Map<string, string>(),
	);
	return taught.map((a) => ({
		...a,
		question: questions.get(`${a.direction}|${a.key}`) ?? null,
	}));
}

/**
 * One shop, person or payer's question, answered or not: what a tapped row
 * or a purchase's screen opens. Null when there is no such payment.
 */
export async function teachOne(
	userId: string,
	key: string,
	direction: Direction,
	deps: TeachDeps = {},
): Promise<TeachAsk | null> {
	const ctx = await loadCtx(userId);
	const payments = paymentsOf(ctx, key, direction);
	const last = payments.at(-1);
	if (!last) return null;
	const name =
		direction === "out"
			? (() => {
					const r = ctx.purchases.find((p) => keyOf(p) === key);
					return r ? (r.merchantName ?? r.merchantRaw) : "Someone";
				})()
			: (ctx.incoming.find((r) => r.payerKey === key)?.payerName ?? "Someone");
	const cents = payments.reduce(
		(sum, p) => sum + Math.round(Math.abs(Number(p.amount)) * 100),
		0,
	);
	return enrich(
		userId,
		ctx,
		{
			key,
			direction,
			name,
			count: payments.length,
			total: { amount: (cents / 100).toFixed(2), currency: last.currency },
			lastAt: last.occurredAt.toISOString(),
			guess:
				direction === "out" && !ctx.labels.get(`out|${key}`)?.category
					? await guessOfKey(userId, key, name)
					: null,
		},
		direction === "in"
			? await hintsOf(userId, ctx, new Date())
			: new Map<string, string>(),
		deps,
	);
}

/** The user's categories over the last 60 days, most used first. */
async function usualCategories(userId: string): Promise<string[]> {
	const since = new Date(Date.now() - 60 * DAY_MS);
	const rows = await db.query.transactions.findMany({
		columns: { category: true },
		where: (t, { and, eq, gte }) =>
			and(eq(t.userId, userId), gte(t.occurredAt, since)),
	});
	const counts = new Map<string, number>();
	for (const r of rows)
		if (r.category && r.category !== "other")
			counts.set(r.category, (counts.get(r.category) ?? 0) + 1);
	return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([c]) => c);
}

export type SaveResult =
	| { ok: true; saved: TeachSaved }
	| { ok: false; status: 400 | 404; error: string };

/**
 * Saves an answer, words, or both, for every payment with this key. A goal
 * answer files the shop under its likeliest category and links the goal;
 * words alone are filed by the decision model, or kept unfiled without it.
 */
export async function saveAnswer(
	userId: string,
	key: string,
	answer: TeachAnswer,
	deps: TeachDeps = {},
): Promise<SaveResult> {
	const { direction } = answer;
	const ask = await teachOne(userId, key, direction, deps);
	if (!ask) return { ok: false, status: 404, error: "Unknown person" };
	let note = answer.note?.trim() || null;
	if (answer.category === undefined && saysNotKnown(note)) {
		if (direction === "in")
			return { ok: true, saved: { changed: 0, filed: null } };
		answer = { ...answer, category: "dont_remember" };
		note = null;
	}
	const goals = (await goalsFor(userId)).filter(
		(g) => g.type !== "save_toward",
	);
	const pool = choicesFor(direction, ask.subject);
	let id = answer.category ?? null;
	let by: "you" | "moosa" = "you";
	if (id === null && note) {
		id = await fileWords(
			userId,
			{ direction, subject: ask.subject, name: ask.name, note, goals },
			deps,
		).catch(() => null);
		by = "moosa";
	}
	const goalId = id ? goalOf(id) : null;
	if (goalId && !goals.some((g) => g.id === goalId))
		return { ok: false, status: 400, error: "That goal isn't yours." };
	const offered = ask.options.concat(ask.more).some((o) => o.id === id);
	const forgot = direction === "out" && id === "dont_remember";
	if (
		id &&
		!goalId &&
		!pool.includes(id) &&
		!offered &&
		!forgot &&
		id !== FALLBACK[direction]
	)
		return { ok: false, status: 400, error: "Pick one of the answers." };
	// A goal answer still files the shop: under the answer Moosa thought
	// likeliest among the plain ones, or "Other".
	const plain = goalId
		? (ask.options.concat(ask.more).find((o) => !goalOf(o.id))?.id ??
			FALLBACK[direction])
		: id;
	const changed = await setLabel(userId, key, {
		direction,
		category: plain ?? "",
		note,
		goalId,
	});
	return {
		ok: true,
		saved: {
			changed,
			filed: id
				? {
						id,
						label: optionLabel(id, direction, ask.subject, goals),
						by,
					}
				: null,
		},
	};
}
