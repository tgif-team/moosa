import { zValidator } from "@hono/zod-validator";
import {
	answerCommitmentSchema,
	commitmentQuerySchema,
	commitmentSaidSchema,
	idSchema,
} from "@moosa/shared";
import { Hono } from "hono";
import { z } from "zod";
import { auth } from "../auth";
import {
	answerStep,
	closeFollowup,
	commitmentState,
	localToday,
	sayOutcome,
} from "../lib/commitments/service";

type Env = { Variables: { userId: string } };

const idParam = z.object({ id: idSchema });

/** Moosa's step on Today, answered and followed up (#266). */
export const commitments = new Hono<Env>()
	.use("*", async (c, next) => {
		const session = await auth.api.getSession({ headers: c.req.raw.headers });
		if (!session) return c.json({ error: "Unauthorized" }, 401);
		c.set("userId", session.user.id);
		await next();
	})
	.get("/", zValidator("query", commitmentQuerySchema), async (c) => {
		const { date } = c.req.valid("query");
		return c.json(await commitmentState(c.get("userId"), date));
	})
	.post("/", zValidator("json", answerCommitmentSchema), async (c) => {
		const body = c.req.valid("json");
		if (body.sourceDate > localToday(new Date()))
			return c.json({ error: "That day hasn't happened yet" }, 400);
		return c.json(await answerStep(c.get("userId"), body));
	})
	.post(
		"/:id/said",
		zValidator("param", idParam),
		zValidator("json", commitmentSaidSchema),
		async (c) => {
			const out = await sayOutcome(
				c.get("userId"),
				c.req.valid("param").id,
				c.req.valid("json").said,
			);
			return out ? c.json(out) : c.json({ error: "Not found" }, 404);
		},
	)
	.post("/:id/close", zValidator("param", idParam), async (c) => {
		await closeFollowup(c.get("userId"), c.req.valid("param").id);
		return c.json({ ok: true });
	});
