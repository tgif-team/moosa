import { zValidator } from "@hono/zod-validator";
import {
	reviewQuerySchema,
	reviewRangeQuerySchema,
	reviewTodayQuerySchema,
	weekQuerySchema,
} from "@moosa/shared";
import { type Context, Hono, type MiddlewareHandler } from "hono";
import { auth } from "../auth";
import {
	defaultReviewDate,
	rangeError,
	reviewDateError,
} from "../lib/review/dates";
import {
	getDailyReview,
	getReviewRange,
	getTodayReview,
} from "../lib/review/service";
import { weekStartError } from "../lib/review/weekly";
import { getWeekSummary } from "../lib/review/weekly-service";

type Env = { Variables: { userId: string } };

// Auth before validation, so a signed-out client always gets 401.
const DAY_MS = 24 * 60 * 60 * 1000;

const requireUser: MiddlewareHandler<Env> = async (c, next) => {
	const session = await auth.api.getSession({ headers: c.req.raw.headers });
	if (!session) return c.json({ error: "Unauthorized" }, 401);
	c.set("userId", session.user.id);
	await next();
};

const invalid = (
	r: {
		success: boolean;
		error?: { issues: { path: PropertyKey[]; message: string }[] };
	},
	c: Context,
) => {
	if (!r.success)
		return c.json(
			{
				error: "Invalid query",
				issues: (r.error?.issues ?? []).map((i) => ({
					path: i.path.map(String).join("."),
					message: i.message,
				})),
			},
			400,
		);
};

/** The Today screen's one call (issue #10) and the score history. */
export const review = new Hono<Env>()
	.use("*", requireUser)
	.get("/", zValidator("query", reviewQuerySchema, invalid), async (c) => {
		const now = new Date();
		const date = c.req.valid("query").date ?? defaultReviewDate(now);
		const error = reviewDateError(date, now);
		if (error) return c.json({ error }, 400);
		const { body, cache } = await getDailyReview(c.get("userId"), date);
		c.header("X-Review-Cache", cache);
		return c.json(body);
	})
	.get(
		"/range",
		zValidator("query", reviewRangeQuerySchema, invalid),
		async (c) => {
			const { from, to } = c.req.valid("query");
			const error = rangeError(from, to, new Date());
			if (error) return c.json({ error }, 400);
			const { days, hits, misses } = await getReviewRange(
				c.get("userId"),
				from,
				to,
			);
			c.header("X-Review-Cache", `hits=${hits}; misses=${misses}`);
			return c.json({ from, to, days });
		},
	)
	.get(
		"/today",
		zValidator("query", reviewTodayQuerySchema, invalid),
		async (c) => {
			const now = new Date();
			const { date } = c.req.valid("query");
			const error = reviewDateError(date, new Date(now.getTime() + DAY_MS));
			if (error) return c.json({ error }, 400);
			const { hits, misses, ...body } = await getTodayReview(
				c.get("userId"),
				date,
				now,
			);
			c.header("X-Review-Cache", `hits=${hits}; misses=${misses}`);
			return c.json(body);
		},
	)
	.get("/week", zValidator("query", weekQuerySchema, invalid), async (c) => {
		const now = new Date();
		const { start } = c.req.valid("query");
		const error = weekStartError(start, now);
		if (error) return c.json({ error }, 400);
		return c.json(await getWeekSummary(c.get("userId"), start, now));
	});
