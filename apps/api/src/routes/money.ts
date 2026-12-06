// Incomes and the user's answers about people (#199).
import { zValidator } from "@hono/zod-validator";
import {
	counterpartyKeySchema,
	counterpartyLabelSchema,
	directionQuerySchema,
	idSchema,
	moneyInQuerySchema,
	setBudgetSchema,
	setSavingGoalSchema,
} from "@moosa/shared";
import { Hono } from "hono";
import { auth } from "../auth";
import { memoryAids } from "../lib/categorise/aids";
import { categoriseStored } from "../lib/categorise/resolve";
import { savingDestinations, setSavingGoal } from "../lib/categorise/savings";
import { budgetFor, setBudget } from "../lib/money/budget";
import {
	asksFor,
	counterpartyOf,
	moneyInOn,
	removeLabel,
	setLabel,
	snooze,
} from "../lib/money/store";
import { refreshLater } from "../lib/moosa/refresh";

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
		return c.json(await asksFor(me));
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
	.put(
		"/people/:key",
		zValidator("json", counterpartyLabelSchema),
		async (c) => {
			const me = await userId(c.req.raw.headers);
			if (!me) return c.json({ error: "Unauthorized" }, 401);
			const key = parseKey(c.req.param("key"));
			if (!key) return c.json({ error: "Unknown person" }, 404);
			const changed = await setLabel(me, key, c.req.valid("json"));
			refreshLater(me);
			return c.json({ changed });
		},
	)
	.delete(
		"/people/:key",
		zValidator("query", directionQuerySchema),
		async (c) => {
			const me = await userId(c.req.raw.headers);
			if (!me) return c.json({ error: "Unauthorized" }, 401);
			const key = parseKey(c.req.param("key"));
			if (!key) return c.json({ error: "Unknown person" }, 404);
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
