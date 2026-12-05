import { zValidator } from "@hono/zod-validator";
import {
	type CheckinResponse,
	checkinQuerySchema,
	putCheckinSchema,
} from "@moosa/shared";
import { Hono, type MiddlewareHandler } from "hono";
import { auth } from "../auth";
import { getCheckin, saveCheckin } from "../lib/checkin";
import { reviewDateError } from "../lib/review/dates";

/**
 * The morning check-in (#66). GET /api/checkin?date= returns
 * { checkin: Checkin | null }; PUT /api/checkin?date= saves the feel, tags
 * and optional sentence and returns { checkin }. Any day up to today
 * (Budapest). It never moves the score.
 */

type Env = { Variables: { userId: string } };

export type CheckinDeps = {
	/** SEAM: tests sign in without a session cookie. */
	userId?: (headers: Headers) => Promise<string | null>;
	now?: () => Date;
};

const sessionUser = async (headers: Headers) =>
	(await auth.api.getSession({ headers }))?.user.id ?? null;

const badDate = { error: "Send date as YYYY-MM-DD." };

export function checkinRouter(deps: CheckinDeps = {}) {
	const now = deps.now ?? (() => new Date());
	// Auth before validation, so a signed-out client always gets 401.
	const requireUser: MiddlewareHandler<Env> = async (c, next) => {
		const me = await (deps.userId ?? sessionUser)(c.req.raw.headers);
		if (!me) return c.json({ error: "Unauthorized" }, 401);
		c.set("userId", me);
		await next();
	};
	const query = zValidator("query", checkinQuerySchema, (r, c) => {
		if (!r.success) return c.json(badDate, 400);
	});

	return new Hono<Env>()
		.use("*", requireUser)
		.get("/", query, async (c) => {
			const { date } = c.req.valid("query");
			const error = reviewDateError(date, now());
			if (error) return c.json({ error }, 400);
			const body: CheckinResponse = {
				checkin: await getCheckin(c.get("userId"), date),
			};
			return c.json(body, 200);
		})
		.put(
			"/",
			query,
			zValidator("json", putCheckinSchema, (r, c) => {
				if (!r.success)
					return c.json(
						{
							error:
								"Send feel (rough, low, okay, good or great), up to 3 different tags and an optional note.",
						},
						400,
					);
			}),
			async (c) => {
				const { date } = c.req.valid("query");
				const error = reviewDateError(date, now());
				if (error) return c.json({ error }, 400);
				const body: CheckinResponse = {
					checkin: await saveCheckin(
						c.get("userId"),
						date,
						c.req.valid("json"),
					),
				};
				return c.json(body, 200);
			},
		);
}

export const checkin = checkinRouter();
