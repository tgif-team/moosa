import { zValidator } from "@hono/zod-validator";
import {
	type MoosaOptionsResponse,
	moosaOptionsRequestSchema,
} from "@moosa/shared";
import { Hono, type MiddlewareHandler } from "hono";
import { auth } from "../auth";
import { loadOptions } from "../lib/moosa/option";

/**
 * `POST /moosa/options`: places for a category, behind the tap on a pattern
 * heads-up. The position is in the body, never the URL, because the request
 * logger prints paths; it is used for this pick and not stored or logged.
 */

type Env = { Variables: { userId: string } };

type UserIdOf = (headers: Headers) => Promise<string | undefined>;

const sessionUser: UserIdOf = async (headers) =>
	(await auth.api.getSession({ headers }))?.user.id;

export function moosaOptionsRouter(
	load: typeof loadOptions = loadOptions,
	userIdOf: UserIdOf = sessionUser,
) {
	// Auth before validation, so a signed-out client always gets 401.
	const requireUser: MiddlewareHandler<Env> = async (c, next) => {
		const userId = await userIdOf(c.req.raw.headers);
		if (!userId) return c.json({ error: "Unauthorized" }, 401);
		c.set("userId", userId);
		await next();
	};
	return new Hono<Env>().post(
		"/options",
		requireUser,
		zValidator("json", moosaOptionsRequestSchema, (r, c) => {
			if (!r.success) return c.json({ error: "Invalid request" }, 400);
		}),
		async (c) => {
			const { category, position } = c.req.valid("json");
			const options = await load(
				c.get("userId"),
				new Date(),
				category,
				position ?? null,
			);
			return c.json({ options } satisfies MoosaOptionsResponse);
		},
	);
}

export const moosaOptions = moosaOptionsRouter();
