import { and, db, eq, moneyQuestions } from "@moosa/db";
import {
	type CreateGoal,
	createGoalSchema,
	type MoneyQuestion,
	type QuestionAnswer,
	type TeachAsk,
} from "@moosa/shared";
import { z } from "zod";
import { mainCurrency } from "../days/build";
import { addGoal, MAX_GOALS } from "../goals";
import { fold } from "../import/normalise";
import { TIME_ZONE } from "../import/values";
import { askOrNull, type SeamDeps } from "../llm-seam";
import { formatMoney } from "../money";
import { hiddenKeys, maskPeople } from "../money/store";
import { optionLabel } from "../money/teach";
import { getUserGoals } from "../pause/goals";
import { localParts, toMoney } from "../score/util";
import { aiUsesPurchaseDetails } from "../settings";
import { isPersonRow, keyOf } from "./names";
import { sharedDetails } from "./shared";

export const QUESTION_MAX = 160;

const ASK_TASK =
	"You write the question on a money card in a budgeting app, like a smart friend would ask it. For each item write one short question (at most 160 characters) about these payments: friendly, forward-looking, and offering the likely answers in words ('Rent, your half of something, or a loan?'). Use the guess as the first likely answer when there is one. Never write 'What was this?'. Never invent a name.";

const askSchema = z.object({
	items: z.array(z.object({ id: z.string(), question: z.string() })),
});

const askIdOf = (a: TeachAsk) => `${a.direction}|${a.key}`;
const cacheIdOf = (a: TeachAsk) => `ask:${askIdOf(a)}|${a.count}`;

const usable = (q: string, max = QUESTION_MAX) =>
	q.length > 0 && q.length <= max && !/\d{5,}/.test(q);

export async function writeAskQuestions(
	userId: string,
	asks: TeachAsk[],
	deps: SeamDeps & { aiOn?: (userId: string) => Promise<boolean> } = {},
): Promise<Map<string, string>> {
	const out = new Map<string, string>();
	if (!asks.length) return out;
	if (!(await (deps.aiOn ?? aiUsesPurchaseDetails)(userId))) return out;
	const cacheIds = asks.map(cacheIdOf);
	const kept = await db.query.moneyQuestions.findMany({
		where: (q, { and, eq, inArray }) =>
			and(eq(q.userId, userId), inArray(q.id, cacheIds)),
	});
	const keptText = new Map(kept.map((k) => [k.id, k.text]));
	const todo: TeachAsk[] = [];
	for (const a of asks) {
		const text = keptText.get(cacheIdOf(a));
		if (text) out.set(askIdOf(a), text);
		else todo.push(a);
	}
	if (!todo.length) return out;
	const items = todo.map((a, i) => ({
		id: String(i),
		subject: a.subject === "person" ? "a person" : `a shop called ${a.name}`,
		direction: a.direction === "out" ? "paid" : "received",
		count: a.count,
		total: formatMoney(Number(a.total.amount), a.total.currency),
		last: a.lastAt.slice(0, 10),
		guess: a.guess ? optionLabel(a.guess.id, a.direction, a.subject) : null,
	}));
	const answer = await askOrNull(
		{ task: ASK_TASK, input: { items }, schema: askSchema },
		deps,
	);
	const byId = new Map(todo.map((a, i) => [String(i), a]));
	const rows: (typeof moneyQuestions.$inferInsert)[] = [];
	for (const item of answer?.items ?? []) {
		const a = byId.get(item.id);
		const question = item.question.trim();
		if (!a || out.has(askIdOf(a)) || !usable(question)) continue;
		out.set(askIdOf(a), question);
		rows.push({ userId, id: cacheIdOf(a), text: question, status: "open" });
	}
	if (rows.length)
		await db.insert(moneyQuestions).values(rows).onConflictDoNothing();
	return out;
}

export const GROUP_QUESTION_MAX = 220;

const DAY_MS = 86_400_000;
const LEFT_OUT = new Set([
	"transfer",
	"saved",
	"rent",
	"utilities",
	"phone",
	"insurance",
]);

const GROUP_TASK =
	"You write questions about spending patterns in a budgeting app, like a smart friend would ask them. Each group is a kind of spending with its shops, how many payments, the total this month, whether it repeats monthly, its category and the goal types the user already has. For each group write one short, forward-looking question (at most 220 characters) that names the pattern ('You're paying for AI tools every month (Claude, ChatGPT, 21 000 Ft). Using them for yourself or building something? Want a monthly limit?'). Then offer one concrete goal: a 'limit' (subject, capAmount as a number in the same currency, period: day, week or month) or a 'swap' (situation, avoid, prefer), with words: the goal as the user would say it. Use 'none' when no goal fits. Never invent a name.";

const offerSchema = z.object({
	type: z.enum(["limit", "swap", "none"]),
	subject: z.string().nullish(),
	capAmount: z.number().nullish(),
	period: z.string().nullish(),
	situation: z.string().nullish(),
	avoid: z.string().nullish(),
	prefer: z.string().nullish(),
	words: z.string().nullish(),
});

const groupAnswerSchema = z.object({
	groups: z.array(
		z.object({ id: z.string(), question: z.string(), offer: offerSchema }),
	),
});

type Deps = SeamDeps & { aiOn?: (userId: string) => Promise<boolean> };

const monthOf = (at: Date) =>
	localParts(at.toISOString(), TIME_ZONE).date.slice(0, 7);

const slugOf = (kind: string) =>
	fold(kind)
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "");

const slugOfId = (id: string) => id.slice("group:".length, id.lastIndexOf("|"));

function toGoal(
	offer: z.infer<typeof offerSchema>,
	currency: string,
): CreateGoal | null {
	const goal =
		offer.type === "limit"
			? {
					type: offer.type,
					originalWords: offer.words,
					subject: offer.subject,
					cap: { amount: String(offer.capAmount), currency },
					period: offer.period,
				}
			: offer.type === "swap"
				? {
						type: offer.type,
						originalWords: offer.words,
						situation: offer.situation,
						avoid: offer.avoid,
						prefer: offer.prefer,
					}
				: null;
	return goal ? (createGoalSchema.safeParse(goal).data ?? null) : null;
}

const offerLabelOf = (offer: CreateGoal | null) =>
	offer?.type === "limit"
		? `Keep ${offer.subject} under ${formatMoney(Number(offer.cap.amount), offer.cap.currency)} a ${offer.period}`
		: offer?.type === "swap"
			? `Try ${offer.prefer} instead`
			: null;

type Group = {
	slug: string;
	kind: string;
	names: string[];
	keys: Set<string>;
	count: number;
	total: number;
	categories: Map<string, number>;
};

export async function moneyQuestionsFor(
	userId: string,
	now = new Date(),
	deps: Deps = {},
): Promise<MoneyQuestion[]> {
	const aiOn = await (deps.aiOn ?? aiUsesPurchaseDetails)(userId);
	const since = new Date(now.getTime() - 30 * DAY_MS);
	const [rows, hidden] = await Promise.all([
		db.query.transactions.findMany({
			columns: {
				amount: true,
				currency: true,
				merchantName: true,
				merchantRaw: true,
				category: true,
				occurredAt: true,
				source: true,
			},
			where: (t, { and, eq, gte, inArray, lte }) =>
				and(
					eq(t.userId, userId),
					inArray(t.source, ["bank", "import"]),
					gte(t.occurredAt, new Date(now.getTime() - 90 * DAY_MS)),
					lte(t.occurredAt, now),
				),
		}),
		hiddenKeys(userId),
	]);
	const masked = maskPeople(rows, hidden);
	const spent = rows.filter((r, i) => masked[i] === r && Number(r.amount) > 0);
	const details = await sharedDetails([...new Set(spent.map(keyOf))]);
	const months = new Map<string, Set<string>>();
	for (const r of spent) {
		const key = keyOf(r);
		months.set(key, (months.get(key) ?? new Set()).add(monthOf(r.occurredAt)));
	}
	const recent = spent.filter(
		(r) =>
			r.occurredAt >= since &&
			!LEFT_OUT.has(r.category ?? "") &&
			!isPersonRow(r, details.get(keyOf(r))),
	);
	const currency = mainCurrency(recent);
	const groups = new Map<string, Group>();
	for (const r of recent) {
		const key = keyOf(r);
		const kind = details.get(key)?.kind;
		const slug = kind ? slugOf(kind) : "";
		if (r.currency !== currency || !kind || !slug) continue;
		const g: Group = groups.get(slug) ?? {
			slug,
			kind,
			names: [],
			keys: new Set(),
			count: 0,
			total: 0,
			categories: new Map(),
		};
		const name = details.get(key)?.name ?? r.merchantName ?? r.merchantRaw;
		if (!g.names.includes(name)) g.names.push(name);
		g.keys.add(key);
		g.count++;
		g.total += Number(r.amount);
		if (r.category)
			g.categories.set(r.category, (g.categories.get(r.category) ?? 0) + 1);
		groups.set(slug, g);
	}
	const month = monthOf(now);
	const idOf = (g: Group) => `group:${g.slug}|${month}`;
	const stored = await db.query.moneyQuestions.findMany({
		where: (q, { and, eq, like }) =>
			and(eq(q.userId, userId), like(q.id, "group:%")),
	});
	const byId = new Map(stored.map((s) => [s.id, s]));
	const fine = new Set(
		stored.filter((s) => s.status === "fine").map((s) => slugOfId(s.id)),
	);
	const chosen = [...groups.values()]
		.filter((g) => {
			const s = byId.get(idOf(g));
			return (
				(g.count >= 2 || g.total >= 10_000) &&
				!fine.has(g.slug) &&
				s?.status !== "accepted" &&
				!(s?.status === "later" && s.snoozedUntil && s.snoozedUntil > now)
			);
		})
		.sort((a, b) => b.total - a.total)
		.slice(0, 3);
	const texts = new Map<
		string,
		{ question: string; offer: CreateGoal | null }
	>();
	for (const g of chosen) {
		const s = byId.get(idOf(g));
		if (s)
			texts.set(idOf(g), {
				question: s.text,
				offer: createGoalSchema.safeParse(s.offer).data ?? null,
			});
	}
	const todo = chosen.filter((g) => !texts.has(idOf(g)));
	if (todo.length && aiOn) {
		const goalTypes = [
			...new Set((await getUserGoals(userId)).map((g) => g.type)),
		];
		const answer = await askOrNull(
			{
				task: GROUP_TASK,
				input: {
					groups: todo.map((g) => ({
						id: idOf(g),
						kind: g.kind,
						names: g.names.slice(0, 4),
						count: g.count,
						total: formatMoney(g.total, currency),
						monthly: [...g.keys].some((k) => (months.get(k)?.size ?? 0) >= 2),
						category:
							[...g.categories].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null,
						goalTypes,
					})),
				},
				schema: groupAnswerSchema,
			},
			deps,
		);
		const wanted = new Set(todo.map(idOf));
		const rows: (typeof moneyQuestions.$inferInsert)[] = [];
		for (const item of answer?.groups ?? []) {
			const question = item.question.trim();
			if (
				!wanted.has(item.id) ||
				texts.has(item.id) ||
				!usable(question, GROUP_QUESTION_MAX)
			)
				continue;
			const offer = toGoal(item.offer, currency);
			texts.set(item.id, { question, offer });
			rows.push({ userId, id: item.id, text: question, offer, status: "open" });
		}
		if (rows.length)
			await db.insert(moneyQuestions).values(rows).onConflictDoNothing();
	}
	return chosen.flatMap((g) => {
		const t = texts.get(idOf(g));
		return t
			? [
					{
						id: idOf(g),
						title: g.kind,
						names: g.names.slice(0, 4),
						count: g.count,
						total: toMoney(g.total, currency),
						question: t.question,
						offer: t.offer,
						offerLabel: offerLabelOf(t.offer),
					},
				]
			: [];
	});
}

export async function answerMoneyQuestion(
	userId: string,
	id: string,
	answer: QuestionAnswer["answer"],
	now = new Date(),
): Promise<
	{ ok: true } | { ok: false; status: 400 | 404 | 409; error: string }
> {
	const row = await db.query.moneyQuestions.findFirst({
		where: (q, { and, eq }) => and(eq(q.userId, userId), eq(q.id, id)),
	});
	if (!row) return { ok: false, status: 404, error: "Unknown question" };
	const mine = and(
		eq(moneyQuestions.userId, userId),
		eq(moneyQuestions.id, id),
	);
	if (answer === "accept") {
		if (row.status === "accepted") return { ok: true };
		const offer = createGoalSchema.safeParse(row.offer).data;
		if (!offer) return { ok: false, status: 400, error: "Nothing to set up." };
		if ((await getUserGoals(userId)).length >= MAX_GOALS)
			return {
				ok: false,
				status: 409,
				error: `You already have ${MAX_GOALS} goals.`,
			};
		await addGoal(userId, offer);
		await db.update(moneyQuestions).set({ status: "accepted" }).where(mine);
	} else
		await db
			.update(moneyQuestions)
			.set(
				answer === "fine"
					? { status: "fine" }
					: {
							status: "later",
							snoozedUntil: new Date(now.getTime() + 7 * DAY_MS),
						},
			)
			.where(mine);
	return { ok: true };
}
