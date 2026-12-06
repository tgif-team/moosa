// Incomes and the user's answers about people (#199).
import { zValidator } from "@hono/zod-validator";
import {
	counterpartyKeySchema,
	directionQuerySchema,
	directionSchema,
	idSchema,
	moneyInQuerySchema,
	questionAnswerSchema,
	setBudgetSchema,
	setSavingGoalSchema,
	teachAnswerSchema,
} from "@moosa/shared";
import { Hono } from "hono";
import { auth } from "../auth";
import { memoryAids } from "../lib/categorise/aids";
import {
	answerMoneyQuestion,
	moneyQuestionsFor,
} from "../lib/categorise/questions";
import { categoriseStored } from "../lib/categorise/resolve";
import { savingDestinations, setSavingGoal } from "../lib/categorise/savings";
import { budgetFor, setBudget } from "../lib/money/budget";
import {
	groupDetail,
	groupsFor,
	paymentDetail,
	splitOffers,
} from "../lib/money/payment-reads";
import {
	counterpartyOf,
	moneyInOn,
	removeLabel,
	snooze,
} from "../lib/money/store";
import { saveAnswer, teachAsksFor, teachOne } from "../lib/money/teach";
import { refreshLater } from "../lib/moosa/refresh";
import { freezeSettledForKey } from "../lib/review/freeze";

const userId = async (headers: Headers) =>
	(await auth.api.getSession({ headers }))?.user.id;

const parseKey = (raw: string | undefined) =>
	counterpartyKeySchema.safeParse(raw).data;

export const money = new Hono()
	.get("/in", zValidator("query", moneyInQuerySchema), async (c) => {
		const me = await userId(c.req.raw.headers);
		if (!me) return c.json({ error: "Unauthorized" }, 401);
		return c.json(await moneyInOn(me, c.req.valid("query").date));
	})
	.get("/budget", async (c) => {
		const me = await userId(c.req.raw.headers);
		if (!me) return c.json({ error: "Unauthorized" }, 401);
		return c.json(await budgetFor(me));
	})
	.put("/budget", zValidator("json", setBudgetSchema), async (c) => {
		const me = await userId(c.req.raw.headers);
		if (!me) return c.json({ error: "Unauthorized" }, 401);
		const { amount, currency } = c.req.valid("json");
		const known = await budgetFor(me);
		await setBudget(
			me,
			amount,
			currency ?? known.monthly?.currency ?? known.spent?.currency ?? "HUF",
		);
		return c.json(await budgetFor(me));
	})
	.get("/ask", async (c) => {
		const me = await userId(c.req.raw.headers);
		if (!me) return c.json({ error: "Unauthorized" }, 401);
		return c.json(await teachAsksFor(me));
	})
	.get("/questions", async (c) => {
		const me = await userId(c.req.raw.headers);
		if (!me) return c.json({ error: "Unauthorized" }, 401);
		return c.json(await moneyQuestionsFor(me));
	})
	.post(
		"/questions/:id",
		zValidator("json", questionAnswerSchema),
		async (c) => {
			const me = await userId(c.req.raw.headers);
			if (!me) return c.json({ error: "Unauthorized" }, 401);
			const { answer } = c.req.valid("json");
			const result = await answerMoneyQuestion(me, c.req.param("id"), answer);
			if (!result.ok) return c.json({ error: result.error }, result.status);
			if (answer === "accept") refreshLater(me);
			return c.json(result);
		},
	)
	// #235: one shop, person or payer's card, answered or not.
	.get("/teach/:direction/:key", async (c) => {
		const me = await userId(c.req.raw.headers);
		if (!me) return c.json({ error: "Unauthorized" }, 401);
		const key = parseKey(c.req.param("key"));
		const direction = directionSchema.safeParse(c.req.param("direction")).data;
		if (!key || !direction) return c.json({ error: "Unknown person" }, 404);
		const ask = await teachOne(me, key, direction);
		if (!ask) return c.json({ error: "Unknown person" }, 404);
		return c.json(ask);
	})
	.get("/saving", async (c) => {
		const me = await userId(c.req.raw.headers);
		if (!me) return c.json({ error: "Unauthorized" }, 401);
		return c.json(await savingDestinations(me));
	})
	.put("/saving/:key", zValidator("json", setSavingGoalSchema), async (c) => {
		const me = await userId(c.req.raw.headers);
		if (!me) return c.json({ error: "Unauthorized" }, 401);
		const key = parseKey(c.req.param("key"));
		if (!key) return c.json({ error: "Unknown destination" }, 404);
		const ok = await setSavingGoal(me, key, c.req.valid("json").goalId);
		if (!ok) return c.json({ error: "Unknown goal" }, 404);
		refreshLater(me);
		return c.json({ ok: true });
	})
	.get("/aids/:key", async (c) => {
		const me = await userId(c.req.raw.headers);
		if (!me) return c.json({ error: "Unauthorized" }, 401);
		const key = parseKey(c.req.param("key"));
		if (!key) return c.json({ error: "Unknown person" }, 404);
		return c.json(await memoryAids(me, key));
	})
	.get("/of/:transactionId", async (c) => {
		const me = await userId(c.req.raw.headers);
		if (!me) return c.json({ error: "Unauthorized" }, 401);
		const id = idSchema.safeParse(c.req.param("transactionId")).data;
		if (!id) return c.json({ error: "Transaction not found" }, 404);
		return c.json({ counterparty: await counterpartyOf(me, id) });
	})
	.get("/payment/:transactionId", async (c) => {
		const me = await userId(c.req.raw.headers);
		if (!me) return c.json({ error: "Unauthorized" }, 401);
		const id = idSchema.safeParse(c.req.param("transactionId")).data;
		const detail = id ? await paymentDetail(me, id) : null;
		if (!detail) return c.json({ error: "Transaction not found" }, 404);
		return c.json(detail);
	})
	.get("/splits", async (c) => {
		const me = await userId(c.req.raw.headers);
		if (!me) return c.json({ error: "Unauthorized" }, 401);
		return c.json(await splitOffers(me));
	})
	.get("/groups", async (c) => {
		const me = await userId(c.req.raw.headers);
		if (!me) return c.json({ error: "Unauthorized" }, 401);
		return c.json(await groupsFor(me));
	})
	.get("/groups/:id", async (c) => {
		const me = await userId(c.req.raw.headers);
		if (!me) return c.json({ error: "Unauthorized" }, 401);
		const id = idSchema.safeParse(c.req.param("id")).data;
		const group = id ? await groupDetail(me, id) : null;
		if (!group) return c.json({ error: "Unknown group" }, 404);
		return c.json(group);
	})
	.put("/people/:key", zValidator("json", teachAnswerSchema), async (c) => {
		const me = await userId(c.req.raw.headers);
		if (!me) return c.json({ error: "Unauthorized" }, 401);
		const key = parseKey(c.req.param("key"));
		if (!key) return c.json({ error: "Unknown person" }, 404);
		// #258: settled days keep the category they were scored with.
		await freezeSettledForKey(me, key);
		const result = await saveAnswer(me, key, c.req.valid("json"));
		if (!result.ok) return c.json({ error: result.error }, result.status);
		refreshLater(me);
		return c.json(result.saved);
	})
	.delete(
		"/people/:key",
		zValidator("query", directionQuerySchema),
		async (c) => {
			const me = await userId(c.req.raw.headers);
			if (!me) return c.json({ error: "Unauthorized" }, 401);
			const key = parseKey(c.req.param("key"));
			if (!key) return c.json({ error: "Unknown person" }, 404);
			await freezeSettledForKey(me, key);
			const removed = await removeLabel(
				me,
				key,
				c.req.valid("query").direction,
			);
			if (!removed) return c.json({ error: "Unknown person" }, 404);
			await categoriseStored(me).catch(() =>
				console.warn("[categorise] stored shops not categorised"),
			);
			refreshLater(me);
			return c.json({ removed });
		},
	)
	.post(
		"/people/:key/snooze",
		zValidator("json", directionQuerySchema),
		async (c) => {
			const me = await userId(c.req.raw.headers);
			if (!me) return c.json({ error: "Unauthorized" }, 401);
			const key = parseKey(c.req.param("key"));
			if (!key) return c.json({ error: "Unknown person" }, 404);
			await snooze(me, key, c.req.valid("json").direction);
			return c.json({ snoozed: true });
		},
	);
