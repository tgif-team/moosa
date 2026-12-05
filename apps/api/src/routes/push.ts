import { zValidator } from "@hono/zod-validator";
import { db, pushTokens } from "@moosa/db";
import { pushTokenSchema } from "@moosa/shared";
import { Hono, type MiddlewareHandler } from "hono";
import { auth } from "../auth";

type Env = { Variables: { userId: string } };

const requireUser: MiddlewareHandler<Env> = async (c, next) => {
	const session = await auth.api.getSession({ headers: c.req.raw.headers });
	if (!session) return c.json({ error: "Unauthorized" }, 401);
	c.set("userId", session.user.id);
	await next();
};

export const pushToken = new Hono<Env>().post(
	"/",
	requireUser,
	zValidator("json", pushTokenSchema, (r, c) => {
		if (!r.success) return c.json({ error: "Invalid token" }, 400);
	}),
	async (c) => {
		const userId = c.get("userId");
		const { token } = c.req.valid("json");
		await db
			.insert(pushTokens)
			.values({ token, userId })
			.onConflictDoUpdate({
				target: pushTokens.token,
				set: { userId, updatedAt: new Date() },
			});
		return c.json({ ok: true });
	},
);
