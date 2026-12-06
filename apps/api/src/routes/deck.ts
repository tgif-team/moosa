// The question deck (#265): GET /api/deck/older, the older purchases Moosa
// would like to understand. The deck's other questions come from
// /api/money/ask ("Who's this?") and /api/review (today and yesterday).
import { Hono } from "hono";
import { auth } from "../auth";
import { olderPurchases } from "../lib/deck/older";

const userId = async (headers: Headers) =>
	(await auth.api.getSession({ headers }))?.user.id;

export const deck = new Hono().get("/older", async (c) => {
	const me = await userId(c.req.raw.headers);
	if (!me) return c.json({ error: "Unauthorized" }, 401);
	return c.json({ purchases: await olderPurchases(me) });
});
