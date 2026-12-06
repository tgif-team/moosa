// Your money over any period (#238): GET /api/period and its one sentence.
import { zValidator } from "@hono/zod-validator";
import { db } from "@moosa/db";
import type { Goal } from "@moosa/shared";
import { periodQuerySchema } from "@moosa/shared";
import { Hono } from "hono";
import { auth } from "../auth";
import { toWire } from "../lib/goals";
import { getPeriod, periodError } from "../lib/period/load";
import { storyFor } from "../lib/period/story";
import { todayIn } from "../lib/review/dates";

const userId = async (headers: Headers) =>
	(await auth.api.getSession({ headers }))?.user.id;

const invalid = (
	result: { success: boolean },
	c: { json: (body: unknown, status: 400) => Response },
) => (result.success ? undefined : c.json({ error: "Invalid period" }, 400));

export const period = new Hono()
	.get("/", zValidator("query", periodQuerySchema, invalid), async (c) => {
		const me = await userId(c.req.raw.headers);
		if (!me) return c.json({ error: "Unauthorized" }, 401);
		const { from, to, unit } = c.req.valid("query");
		const today = todayIn(new Date());
		const error = periodError(from, to, today);
		if (error) return c.json({ error }, 400);
		return c.json(await getPeriod(me, { from, to, unit, today }));
	})
	.get("/story", zValidator("query", periodQuerySchema, invalid), async (c) => {
		const me = await userId(c.req.raw.headers);
		if (!me) return c.json({ error: "Unauthorized" }, 401);
		const { from, to, unit } = c.req.valid("query");
		const today = todayIn(new Date());
		const error = periodError(from, to, today);
		if (error) return c.json({ error }, 400);
		const summary = await getPeriod(me, { from, to, unit, today });
		const rows = await db.query.goals.findMany({
			where: (g, { eq }) => eq(g.userId, me),
		});
		const goals: Goal[] = rows.flatMap((r) => {
			const g = toWire(r);
			return g.success ? [g.data] : [];
		});
		return c.json(
			await storyFor(me, summary, {}, Date.now(), undefined, goals),
		);
	});
