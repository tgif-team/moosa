import { zValidator } from "@hono/zod-validator";
import { tellDaySchema } from "@moosa/shared";
import { Hono, type MiddlewareHandler } from "hono";
import { auth } from "../auth";
import { dayInsights } from "../lib/days/insights";
import { tellDay } from "../lib/days/tell";

type Env = { Variables: { userId: string } };

type UserIdOf = (headers: Headers) => Promise<string | undefined>;

const sessionUser: UserIdOf = async (headers) =>
	(await auth.api.getSession({ headers }))?.user.id;

export type DaysLearnService = {
	tell: typeof tellDay;
	insights: typeof dayInsights;
};

const live: DaysLearnService = { tell: tellDay, insights: dayInsights };

/**
 * Your days, the learning half (#268): tell Moosa what you did in a
 * sentence, and the cards on what your days do to your money. Mounted on
 * `/days` next to `routes/days.ts`.
 */
export function daysLearnRoute(
	service: DaysLearnService = live,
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
		.onError((err, c) => {
			// Never the error itself: it can quote the user's own words.
			console.error(`days request failed: ${err.name}`);
			return c.json({ error: "Moosa could not do that just now." }, 500);
		})
		.post("/tell", requireUser, zValidator("json", tellDaySchema), async (c) =>
			c.json(await service.tell(c.get("userId"), c.req.valid("json"))),
		)
		.get("/insights", requireUser, async (c) =>
			c.json(await service.insights(c.get("userId"))),
		);
}

export const daysLearn = daysLearnRoute();
