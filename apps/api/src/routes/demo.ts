import { zValidator } from "@hono/zod-validator";
import { seedUser } from "@moosa/db";
import { demoNudgeSchema } from "@moosa/shared";
import { Hono } from "hono";
import { auth } from "../auth";
import { demoMoment } from "../lib/moosa/demo-moment";
import { speak } from "../lib/moosa/speak";

export const demo = new Hono()
	.post("/reset", async (c) => {
		const session = await auth.api.getSession({ headers: c.req.raw.headers });
		if (!session) return c.json({ error: "Unauthorized" }, 401);
		return c.json(await seedUser(session.user.id));
	})
	.post("/nudge", zValidator("json", demoNudgeSchema), async (c) => {
		const session = await auth.api.getSession({ headers: c.req.raw.headers });
		if (!session) return c.json({ error: "Unauthorized" }, 401);
		const body = c.req.valid("json");
		const at = body.at
			? new Date(body.at)
			: body.moment === "tuesday"
				? demoMoment(new Date())
				: new Date();
		const force = !!body.force;
		return c.json(
			await speak(
				session.user.id,
				{ type: "demo", at: at.toISOString(), forced: force },
				{ at, force, position: body.position },
			),
		);
	});
