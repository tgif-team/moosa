import { zValidator } from "@hono/zod-validator";
import { daysQuerySchema } from "@moosa/shared";
import { Hono, type MiddlewareHandler } from "hono";
import { auth } from "../auth";
import { type DaysService, daysService } from "../lib/days/service";

type Env = { Variables: { userId: string } };

type UserIdOf = (headers: Headers) => Promise<string | undefined>;

const sessionUser: UserIdOf = async (headers) =>
	(await auth.api.getSession({ headers }))?.user.id;

/** "Your days" (#239): the days side by side, and what each connection gave. */
export function daysRoute(
	service: DaysService = daysService,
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
		.onError((err, c) => {
			// Never the error itself: database errors can quote event titles.
			console.error(`days request failed: ${err.name}`);
			return c.json({ error: "Your days could not be loaded." }, 500);
		})
		.get("/", zValidator("query", daysQuerySchema), async (c) =>
			c.json(await service.days(c.get("userId"), c.req.valid("query"))),
		)
		.get("/sources", async (c) =>
			c.json(await service.sources(c.get("userId"))),
		);
}

export const days = daysRoute();
