import type { WorkoutToday } from "@moosa/shared";
import { Hono, type MiddlewareHandler } from "hono";
import { auth } from "../auth";
import { markTrained, unmarkTrained, workoutToday } from "../lib/gym/store";

/**
 * "Trained today" (#145). GET /api/workouts/today: whether the user might
 * train (a recurring gym payment) and whether today has a workout, from
 * their own tap ("user") or a recorded one ("recorded"). PUT adds the tap
 * as a workout row with source "user", so the score's workout feature
 * reads today as a training day. DELETE removes only that tap. No answer
 * means nothing is assumed.
 */

type Env = { Variables: { userId: string } };

export type WorkoutsDeps = {
	/** SEAM: tests sign in without a session cookie. */
	userId?: (headers: Headers) => Promise<string | null>;
	now?: () => Date;
};

const sessionUser = async (headers: Headers) =>
	(await auth.api.getSession({ headers }))?.user.id ?? null;

export function workoutsRouter(deps: WorkoutsDeps = {}) {
	const now = deps.now ?? (() => new Date());
	const requireUser: MiddlewareHandler<Env> = async (c, next) => {
		const me = await (deps.userId ?? sessionUser)(c.req.raw.headers);
		if (!me) return c.json({ error: "Unauthorized" }, 401);
		c.set("userId", me);
		await next();
	};

	return new Hono<Env>()
		.use("*", requireUser)
		.get("/today", async (c) => {
			const body: WorkoutToday = await workoutToday(c.get("userId"), now());
			return c.json(body, 200);
		})
		.put("/today", async (c) => {
			const body: WorkoutToday = await markTrained(c.get("userId"), now());
			return c.json(body, 200);
		})
		.delete("/today", async (c) => {
			const body: WorkoutToday = await unmarkTrained(c.get("userId"), now());
			return c.json(body, 200);
		});
}

export const workoutRoutes = workoutsRouter();
