import { db } from "@moosa/db";
import {
	type Budget,
	categoryLabel,
	categoryWords,
	type Direction,
	type HabitSummary,
	incomeLabel,
	type KnowsLine,
	type KnowsResponse,
	type Money,
	NOTICED_HABIT_LIMITS,
	type NoticedHabit,
	noticedHabitKindSchema,
	type PatternVerdict,
	PURCHASE_CONTEXT_KINDS,
	PURCHASE_CONTEXT_LABELS,
	type PurchaseContextKind,
} from "@moosa/shared";
import { recentCommitments } from "./commitments/service";
import { habitRows } from "./habits/store";
import { userSummary } from "./import/history";
import { formatMoney } from "./money";
import { budgetFor } from "./money/budget";
import { groupsFor, learnedPairs } from "./money/payment-reads";
import { peopleFor } from "./money/store";
import { dbPatternStore } from "./patterns/store";

export const ANSWERS_MIN = 3;
export const ANSWERS_DAYS = 90;

export type KnowsInput = {
	habits: {
		id: string;
		kind: string;
		text: string;
		evidence: string;
		answer: string | null;
	}[];
	patterns: {
		id: string;
		active: boolean;
		verdict: PatternVerdict;
		category: string;
		label: string;
		matched: number;
		of: number;
	}[];
	answers: PurchaseContextKind[];
	pauses: { decision: "continued" | "left"; reason: string }[];
	summary: HabitSummary | null;
	people: {
		key: string;
		direction: Direction;
		category: string | null;
		note: string | null;
		name: string | null;
		count: number;
	}[];
	budget: Budget | null;
	groups: { id: string; name: string; count: number; total: Money | null }[];
	pairs: { shop: string; with: string | null; count: number }[];
};

const cut = (s: string, n: number) =>
	s.length <= n ? s : `${s.slice(0, n - 1)}…`;

const upFirst = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

const WEEKDAYS = {
	mon: "Monday",
	tue: "Tuesday",
	wed: "Wednesday",
	thu: "Thursday",
	fri: "Friday",
	sat: "Saturday",
	sun: "Sunday",
} as const;

const USUAL_SOURCE = (days: number) => `From ${days} days of purchases.`;

export function buildKnows(input: KnowsInput): KnowsResponse {
	const lines: KnowsLine[] = [];

	for (const h of input.habits) {
		if (h.answer !== "yes") continue;
		lines.push({
			id: `habit:${h.id}`,
			kind: "habit",
			text: cut(h.text, 200),
			evidence: h.evidence ? cut(h.evidence, 120) : null,
			source: "Noticed in your purchases. You said yes.",
			effect: "Used in your daily insight, Ask Moosa and the Pause question.",
			remove: { type: "habit", id: h.id },
			link: null,
		});
	}

	for (const p of input.patterns) {
		if (p.verdict === "none") continue;
		const words = categoryWords(p.category);
		lines.push({
			id: `pattern:${p.id}`,
			kind: "pattern",
			text: cut(
				p.verdict === "fine"
					? `${upFirst(words)} on ${p.label} is fine for you.`
					: p.verdict === "not_me"
						? `${upFirst(words)} on ${p.label} isn't you. Moosa won't show it again.`
						: `You want to change ${words} on ${p.label}.`,
				200,
			),
			// `of` counts the situation's days, so they are what is named.
			evidence: p.active
				? cut(`${p.matched} of your last ${p.of} ${p.label}`, 120)
				: null,
			source: "Your answer about this pattern.",
			effect:
				p.verdict === "fine"
					? "Counts as a treat on purpose in your score, up to any limit you've set for it. Moosa doesn't nudge about it."
					: null,
			remove: { type: "pattern", id: p.id },
			link: "patterns",
		});
	}

	if (input.answers.length >= ANSWERS_MIN) {
		const count = new Map<PurchaseContextKind, number>();
		for (const k of input.answers) count.set(k, (count.get(k) ?? 0) + 1);
		let best: PurchaseContextKind = PURCHASE_CONTEXT_KINDS[0];
		for (const k of PURCHASE_CONTEXT_KINDS)
			if ((count.get(k) ?? 0) > (count.get(best) ?? 0)) best = k;
		lines.push({
			id: "answers",
			kind: "answers",
			text: `When Moosa asked what was behind a purchase, you most often said: ${PURCHASE_CONTEXT_LABELS[best]}.`,
			evidence: `${count.get(best)} of ${input.answers.length} answers`,
			source: "Your answers on Today, on a purchase and in chat.",
			effect: null,
			remove: null,
			link: null,
		});
	}

	if (input.pauses.length) {
		const total = input.pauses.length;
		const left = input.pauses.filter((p) => p.decision === "left").length;
		const reason = input.pauses.find((p) => p.reason.trim())?.reason;
		lines.push({
			id: "pauses",
			kind: "pauses",
			text: `At checkout you left it ${left} of ${total} ${total === 1 ? "time" : "times"}.`,
			evidence: reason ? `Latest reason: “${cut(reason, 80)}”` : null,
			source: "MoosPause.",
			effect: "Shown at your next Pause in the same kind of shop.",
			remove: null,
			link: "pauses",
		});
	}

	for (const p of input.people) {
		if (!p.category) continue;
		const out = p.direction === "out";
		const who = p.name ?? (out ? "Someone you pay" : "Someone who pays you");
		const what = out ? categoryLabel(p.category) : incomeLabel(p.category);
		const payments = `${p.count} ${p.count === 1 ? "payment" : "payments"}`;
		lines.push({
			id: `person:${p.direction}:${p.key}`,
			kind: "people",
			text: cut(`${out ? "To" : "From"} ${who}: ${what}.`, 200),
			evidence: cut(p.note ? `“${p.note}” · ${payments}` : payments, 120),
			source: "Your answer about this person. Their name stays with Moosa.",
			effect: !out
				? "Shown as money in. It never moves your score."
				: p.category === "transfer" || p.category === "saved"
					? "Left out of your score."
					: `Counts as ${categoryWords(p.category)} in your score.`,
			remove: { type: "person", key: p.key, direction: p.direction },
			link: null,
		});
	}

	for (const g of input.groups) {
		const payments = `${g.count} ${g.count === 1 ? "payment" : "payments"}`;
		lines.push({
			id: `group:${g.id}`,
			kind: "group",
			text: cut(
				g.total
					? `${g.name}: ${formatMoney(Number(g.total.amount), g.total.currency)} across ${payments}.`
					: `${g.name}: ${payments}.`,
				200,
			),
			evidence: null,
			source: "You named it.",
			effect: "Ask Moosa can add it up.",
			remove: null,
			link: "group",
		});
	}

	for (const [n, p] of input.pairs.entries())
		lines.push({
			id: `split:${n}`,
			kind: "split",
			text: cut(
				`${p.shop} with ${p.with ?? "a friend"}: you count your part.`,
				200,
			),
			evidence: `${p.count} ${p.count === 1 ? "time" : "times"}`,
			source: "You confirmed it.",
			effect: "Moosa offers it first next time.",
			remove: null,
			link: null,
		});

	const b = input.budget;
	if (b) {
		for (const st of b.streams) {
			if (!st.assumed || !st.kind) continue;
			const every =
				st.rhythm === "monthly"
					? "a month"
					: st.rhythm === "biweekly"
						? "every two weeks"
						: "a week";
			lines.push({
				id: `stream:${st.key}`,
				kind: "people",
				text: cut(
					`${st.name ?? "Someone"} pays you about ${formatMoney(Number(st.typical.amount), st.typical.currency)} ${every}: ${incomeLabel(st.kind).toLowerCase()}, Moosa thinks.`,
					200,
				),
				evidence: `Assumed from your last ${st.count} payments`,
				source: "Worked out from your money in.",
				effect: "Counts toward your budget. It never moves your score.",
				remove: { type: "person", key: st.key, direction: "in" },
				link: null,
			});
		}
		if (b.monthly) {
			const yours = b.source === "yours";
			lines.push({
				id: "budget",
				kind: "people",
				text: cut(
					`Your budget is about ${formatMoney(Number(b.monthly.amount), b.monthly.currency)} a month${yours ? "." : ": your regular income minus rent and bills."}`,
					200,
				),
				evidence:
					!yours && b.income
						? cut(
								`${formatMoney(Number(b.income.amount), b.income.currency)} in${b.fixed ? `, ${formatMoney(Number(b.fixed.amount), b.fixed.currency)} in bills` : ""}`,
								120,
							)
						: null,
				source: yours
					? "You set it."
					: "Worked out from your money in. Change it on Today.",
				effect:
					"Shown on Today with what's left this month. Your score doesn't use it.",
				remove: null,
				link: null,
			});
		}
	}

	const s = input.summary;
	if (s?.currency && s.learning.stage !== "learning") {
		const { currency } = s;
		const source = USUAL_SOURCE(s.daysCovered);
		const usual = (id: string, text: string, effect: string | null) =>
			lines.push({
				id,
				kind: "usual",
				text,
				evidence: null,
				source,
				effect,
				remove: null,
				link: null,
			});
		usual(
			"usual:month",
			`Your usual month is about ${formatMoney(s.usualMonthlyFlexible, currency)}, not counting rent and bills.`,
			"Your score compares each day with this, not with other people.",
		);
		const [day, value] = Object.entries(s.usualPerWeekday).reduce(
			(a, b) => (b[1] > a[1] ? b : a),
			["mon", 0],
		);
		if (value > 0)
			usual(
				"usual:weekday",
				`${WEEKDAYS[day as keyof typeof WEEKDAYS]}s are your biggest day, about ${formatMoney(value, currency)}.`,
				null,
			);
		const top = s.topCategories[0];
		if (top && top.share > 0)
			usual(
				"usual:category",
				`Most goes to ${top.label.toLowerCase()} (${Math.round(top.share * 100)}%).`,
				null,
			);
	}

	const asking: NoticedHabit[] = input.habits
		.filter((h) => h.answer === null)
		.map((h) => ({
			id: h.id,
			kind: noticedHabitKindSchema.catch("other").parse(h.kind),
			text: cut(h.text, NOTICED_HABIT_LIMITS.textChars),
			evidence: cut(h.evidence, NOTICED_HABIT_LIMITS.evidenceChars),
			answer: null,
		}));

	return { lines, asking };
}

export type KnowsDeps = {
	[K in keyof KnowsInput]: (userId: string) => Promise<KnowsInput[K]>;
};

const defaults: KnowsDeps = {
	habits: habitRows,
	patterns: async (userId) =>
		(await dbPatternStore.list(userId)).map((p) => ({
			id: p.id,
			active: p.active,
			verdict: p.verdict,
			category: p.data.category,
			label: p.data.situation.label,
			matched: p.data.matched,
			of: p.data.of,
		})),
	answers: async (userId) => {
		const since = new Date(Date.now() - ANSWERS_DAYS * 86_400_000);
		const rows = await db.query.purchaseContext.findMany({
			columns: { kind: true },
			where: (c, { and, eq, gte, isNotNull }) =>
				and(eq(c.userId, userId), isNotNull(c.kind), gte(c.updatedAt, since)),
		});
		return rows.flatMap((r) => (r.kind ? [r.kind] : []));
	},
	pauses: (userId) =>
		db.query.purchaseReflections.findMany({
			columns: { decision: true, reason: true },
			where: (r, { eq }) => eq(r.userId, userId),
			orderBy: (r, { desc }) => desc(r.createdAt),
		}),
	summary: userSummary,
	people: peopleFor,
	budget: budgetFor,
	groups: async (userId) =>
		(await groupsFor(userId)).map((g) => ({
			id: g.id,
			name: g.name,
			count: g.count,
			total: g.totals[0] ?? null,
		})),
	pairs: learnedPairs,
};

const EMPTY: KnowsInput = {
	habits: [],
	patterns: [],
	answers: [],
	pauses: [],
	summary: null,
	people: [],
	budget: null,
	groups: [],
	pairs: [],
};

export async function knowsFor(
	userId: string,
	deps: Partial<KnowsDeps> & {
		commitments?: typeof recentCommitments;
	} = {},
): Promise<KnowsResponse> {
	const use = { ...defaults, ...deps };
	const names = Object.keys(EMPTY) as (keyof KnowsInput)[];
	const values = await Promise.all(
		// Async, so a loader that throws before returning is caught too.
		names.map(async (name) => {
			try {
				return await (use[name] as (u: string) => Promise<unknown>)(userId);
			} catch (error) {
				console.warn(`[knows] ${name} not read`, error);
				return EMPTY[name];
			}
		}),
	);
	const knows = buildKnows(
		Object.fromEntries(names.map((n, i) => [n, values[i]])) as KnowsInput,
	);
	// #266: the steps you answered on Today, and how they went.
	const promised = await (deps.commitments ?? recentCommitments)(userId).catch(
		(error: unknown) => {
			console.warn("[knows] commitments not read", error);
			return [];
		},
	);
	return {
		...knows,
		lines: [
			...promised.map((c) => ({
				id: `commitment:${c.id}`,
				kind: "commitment" as const,
				text: c.text.slice(0, 200),
				evidence: c.evidence,
				source: "Moosa's step on Today",
				effect: null,
				remove: null,
				link: null,
			})),
			...knows.lines,
		],
	};
}
