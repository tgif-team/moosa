import { db, moneyQuestions } from "@moosa/db";
import type { TeachAsk } from "@moosa/shared";
import { z } from "zod";
import { askOrNull, type SeamDeps } from "../llm-seam";
import { formatMoney } from "../money";
import { optionLabel } from "../money/teach";
import { aiUsesPurchaseDetails } from "../settings";

export const QUESTION_MAX = 160;

const ASK_TASK =
	"You write the question on a money card in a budgeting app, like a smart friend would ask it. For each item write one short question (at most 160 characters) about these payments: friendly, forward-looking, and offering the likely answers in words ('Rent, your half of something, or a loan?'). Use the guess as the first likely answer when there is one. Never write 'What was this?'. Never invent a name.";

const askSchema = z.object({
	items: z.array(z.object({ id: z.string(), question: z.string() })),
});

const askIdOf = (a: TeachAsk) => `${a.direction}|${a.key}`;
const cacheIdOf = (a: TeachAsk) => `ask:${askIdOf(a)}|${a.count}`;

const usable = (q: string) =>
	q.length > 0 && q.length <= QUESTION_MAX && !/\d{5,}/.test(q);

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
	const items = todo.map((a) => ({
		id: askIdOf(a),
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
	const byId = new Map(todo.map((a) => [askIdOf(a), a]));
	const rows: (typeof moneyQuestions.$inferInsert)[] = [];
	for (const item of answer?.items ?? []) {
		const a = byId.get(item.id);
		const question = item.question.trim();
		if (!a || out.has(item.id) || !usable(question)) continue;
		out.set(item.id, question);
		rows.push({ userId, id: cacheIdOf(a), text: question, status: "open" });
	}
	if (rows.length)
		await db.insert(moneyQuestions).values(rows).onConflictDoNothing();
	return out;
}
