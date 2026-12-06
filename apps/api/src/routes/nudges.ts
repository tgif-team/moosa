import { zValidator } from "@hono/zod-validator";
import { idSchema, nudgeChoiceInputSchema } from "@moosa/shared";
import { Hono, type MiddlewareHandler } from "hono";
import { z } from "zod";
import { auth } from "../auth";
import { cardFor, choose, echoFor, planFor } from "../lib/moosa/nudges";

type Env = { Variables: { userId: string } };

const requireUser: MiddlewareHandler<Env> = async (c, next) => {
	const session = await auth.api.getSession({ headers: c.req.raw.headers });
	if (!session) return c.json({ error: "Unauthorized" }, 401);
	c.set("userId", session.user.id);
	await next();
};

/**
 * Nudges before the decision (#272): the plan the phone schedules as local
 * notifications, the place card, the choice, and its echo.
 */
export const nudges = new Hono<Env>()
	.use("*", requireUser)
	.get("/plan", async (c) =>
		c.json({ notifications: await planFor(c.get("userId")) }),
	)
	.get(
		"/card",
		zValidator(
			"query",
			z.object({ pattern: idSchema, at: z.iso.datetime().optional() }),
		),
		async (c) => {
			const { pattern, at } = c.req.valid("query");
			const card = await cardFor(
				c.get("userId"),
				pattern,
				at ? new Date(at) : new Date(),
			);
			return card ? c.json(card) : c.json({ error: "Not found" }, 404);
		},
	)
	.post("/choice", zValidator("json", nudgeChoiceInputSchema), async (c) => {
		const result = await choose(c.get("userId"), c.req.valid("json"));
		return result.ok ? c.json(result) : c.json({ error: "Not found" }, 404);
	})
	.get("/echo", async (c) => c.json(await echoFor(c.get("userId"))));
