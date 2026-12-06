import { zValidator } from "@hono/zod-validator";
import { breakdownQuerySchema } from "@moosa/shared";
import { Hono } from "hono";
import { auth } from "../auth";
import { breakdownFor } from "../lib/review/breakdown";
import { reviewDateError } from "../lib/review/dates";
import { loadStoredWindow, scoreInputFor } from "../lib/review/load";

type Env = { Variables: { userId: string } };

/**
 * The score breakdown's "what would have helped" (#266). Stored data only,
 * no AI and no calendar refresh, so it answers fast; the sheet shows the
 * parts from the cached review at once and adds these when they land.
 */
export const breakdown = new Hono<Env>()
	.use("*", async (c, next) => {
		const session = await auth.api.getSession({ headers: c.req.raw.headers });
		if (!session) return c.json({ error: "Unauthorized" }, 401);
		c.set("userId", session.user.id);
		await next();
	})
	.get("/", zValidator("query", breakdownQuerySchema), async (c) => {
		const { date } = c.req.valid("query");
		const error = reviewDateError(date, new Date());
		if (error) return c.json({ error }, 400);
		const w = await loadStoredWindow(c.get("userId"), date, date);
		return c.json(breakdownFor(scoreInputFor(w, date)));
	});
