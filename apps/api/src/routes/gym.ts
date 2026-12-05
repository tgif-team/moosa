import { zValidator } from "@hono/zod-validator";
import {
	type GymWeek,
	gymWeekAnswerSchema,
	gymWeekQuerySchema,
} from "@moosa/shared";
import { Hono, type MiddlewareHandler } from "hono";
import { auth } from "../auth";
import { answerWeek, gymWeek } from "../lib/gym/store";
import { answerableWeek } from "../lib/gym/week";

/**
 * The weekly gym question (#145). GET /api/gym/week?week=YYYY-MM-DD: the
 * stored answer for that week (the Monday it starts on; the latest week
 * without one). PUT { week?, answer: "few" | "once" | "none" } stores the
 * answer, for this week or the one before. The reply's `line` is the one
 * calm line about the membership's cost, after three "Not this week" answers
 * in a row, sent once.
 */

type Env = { Variables: { userId: string } };

export type GymDeps = {
	/** SEAM: tests sign in without a session cookie. */
	userId?: (headers: Headers) => Promise<string | null>;
	now?: () => Date;
};

const sessionUser = async (headers: Headers) =>
	(await auth.api.getSession({ headers }))?.user.id ?? null;

const WEEK_ERROR =
	"Send week as the Monday of this week or the week before (YYYY-MM-DD).";

export function gymRouter(deps: GymDeps = {}) {
	const now = deps.now ?? (() => new Date());
	const requireUser: MiddlewareHandler<Env> = async (c, next) => {
		const me = await (deps.userId ?? sessionUser)(c.req.raw.headers);
		if (!me) return c.json({ error: "Unauthorized" }, 401);
		c.set("userId", me);
		await next();
	};

	return new Hono<Env>()
		.use("*", requireUser)
		.get(
			"/week",
			zValidator("query", gymWeekQuerySchema, (r, c) => {
				if (!r.success) return c.json({ error: WEEK_ERROR }, 400);
			}),
			async (c) => {
				const at = now();
				const week = answerableWeek(c.req.valid("query").week, at);
				if (!week) return c.json({ error: WEEK_ERROR }, 400);
				const body: GymWeek = await gymWeek(c.get("userId"), week, at);
				return c.json(body, 200);
			},
		)
		.put(
			"/week",
			zValidator("json", gymWeekAnswerSchema, (r, c) => {
				if (!r.success)
					return c.json(
						{ error: 'Send answer as "few", "once" or "none".' },
						400,
					);
			}),
			async (c) => {
				const at = now();
				const { week: asked, answer } = c.req.valid("json");
				const week = answerableWeek(asked, at);
				if (!week) return c.json({ error: WEEK_ERROR }, 400);
				const body: GymWeek = await answerWeek(
					c.get("userId"),
					week,
					answer,
					at,
				);
				return c.json(body, 200);
			},
		);
}

export const gym = gymRouter();
