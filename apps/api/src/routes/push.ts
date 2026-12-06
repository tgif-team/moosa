import { zValidator } from "@hono/zod-validator";
import { and, db, eq, notificationPrefs, pushTokens } from "@moosa/db";
import { notificationPrefsSchema, pushTokenSchema } from "@moosa/shared";
import { Hono, type MiddlewareHandler } from "hono";
import { auth } from "../auth";

type Env = { Variables: { userId: string } };

const requireUser: MiddlewareHandler<Env> = async (c, next) => {
	const session = await auth.api.getSession({ headers: c.req.raw.headers });
	if (!session) return c.json({ error: "Unauthorized" }, 401);
	c.set("userId", session.user.id);
	await next();
};

const tokenBody = zValidator("json", pushTokenSchema, (r, c) => {
	if (!r.success) return c.json({ error: "Invalid token" }, 400);
});

/** No row means everything on. */
const ALL_ON = { purchases: true, headsUps: true, gym: true };

export const pushToken = new Hono<Env>()
	.post("/", requireUser, tokenBody, async (c) => {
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
	})
	// Sign-out: this phone stops getting the account's pushes. Another user's
	// token is left alone.
	.delete("/", requireUser, tokenBody, async (c) => {
		const { token } = c.req.valid("json");
		await db
			.delete(pushTokens)
			.where(
				and(
					eq(pushTokens.token, token),
					eq(pushTokens.userId, c.get("userId")),
				),
			);
		return c.json({ ok: true });
	})
	.get("/preferences", requireUser, async (c) => {
		const [row] = await db
			.select({
				purchases: notificationPrefs.purchases,
				headsUps: notificationPrefs.headsUps,
				gym: notificationPrefs.gym,
			})
			.from(notificationPrefs)
			.where(eq(notificationPrefs.userId, c.get("userId")));
		return c.json(row ?? ALL_ON);
	})
	.put(
		"/preferences",
		requireUser,
		zValidator("json", notificationPrefsSchema, (r, c) => {
			if (!r.success) return c.json({ error: "Invalid preferences" }, 400);
		}),
		async (c) => {
			const prefs = c.req.valid("json");
			await db
				.insert(notificationPrefs)
				.values({ userId: c.get("userId"), ...prefs })
				.onConflictDoUpdate({
					target: notificationPrefs.userId,
					set: prefs,
				});
			return c.json(prefs);
		},
	);
