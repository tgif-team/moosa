import { zValidator } from "@hono/zod-validator";
import { moosaLineQuerySchema } from "@moosa/shared";
import { Hono, type MiddlewareHandler } from "hono";
import { auth } from "../auth";
import { moosaLine as lineOf } from "../lib/moosa/line";

type Env = { Variables: { userId: string } };

type UserIdOf = (headers: Headers) => Promise<string | undefined>;

const sessionUser: UserIdOf = async (headers) =>
	(await auth.api.getSession({ headers }))?.user.id;

/**
 * `GET /moosa-line?screen=…&transactionId=…&date=…` (#236): the one short
 * line above the Moosa button for the screen open, or `line: null`.
 * `key` lets the app remember a dismissed line.
 */
export function moosaLineRoute(
	line: (
		userId: string,
		q: Parameters<typeof lineOf>[1],
	) => ReturnType<typeof lineOf> = (userId, q) => lineOf(userId, q),
	userIdOf: UserIdOf = sessionUser,
) {
	// Auth before validation, so a signed-out client always gets 401.
	const requireUser: MiddlewareHandler<Env> = async (c, next) => {
		const userId = await userIdOf(c.req.raw.headers);
		if (!userId) return c.json({ error: "Unauthorized" }, 401);
		c.set("userId", userId);
		await next();
	};
	return new Hono<Env>()
		.use("*", requireUser)
		.get("/", zValidator("query", moosaLineQuerySchema), async (c) =>
			c.json(await line(c.get("userId"), c.req.valid("query"))),
		);
}

export const moosaLine = moosaLineRoute();
