// The live balance (#270): GET what it is now, PUT what the user says it is,
// DELETE the user's own entries, GET /safe for safe-to-spend per day.
import { zValidator } from "@hono/zod-validator";
import { setBalanceSchema } from "@moosa/shared";
import { type Context, Hono } from "hono";
import { auth } from "../auth";
import { safeToSpend } from "../lib/balance/safe";
import {
	balanceFor,
	clearBalance,
	refreshBankBalances,
	setBalance,
} from "../lib/balance/store";
import { readSetups } from "../lib/bank/client";
import { clientsFor, psuFrom } from "../lib/bank/refresh";

const userId = async (headers: Headers) =>
	(await auth.api.getSession({ headers }))?.user.id;

/** With the user looking, ask the bank for its balance (at most once a minute). */
async function readBank(c: Context, me: string) {
	const setups = readSetups();
	await refreshBankBalances(me, clientsFor(setups, me), {
		psu: psuFrom(c),
	}).catch(() => console.warn("[balance] bank balance not read"));
}

export const balance = new Hono()
	.get("/", async (c) => {
		const me = await userId(c.req.raw.headers);
		if (!me) return c.json({ error: "Unauthorized" }, 401);
		await readBank(c, me);
		return c.json(await balanceFor(me));
	})
	.put("/", zValidator("json", setBalanceSchema), async (c) => {
		const me = await userId(c.req.raw.headers);
		if (!me) return c.json({ error: "Unauthorized" }, 401);
		const { amount, currency } = c.req.valid("json");
		return c.json(await setBalance(me, amount, currency));
	})
	.delete("/", async (c) => {
		const me = await userId(c.req.raw.headers);
		if (!me) return c.json({ error: "Unauthorized" }, 401);
		await clearBalance(me);
		return c.json(await balanceFor(me));
	})
	.get("/safe", async (c) => {
		const me = await userId(c.req.raw.headers);
		if (!me) return c.json({ error: "Unauthorized" }, 401);
		await readBank(c, me);
		return c.json(await safeToSpend(me));
	});
