import { zValidator } from "@hono/zod-validator";
import {
	idSchema,
	type NoticedHabitResponse,
	type NoticedHabitsResponse,
	noticedHabitsQuerySchema,
	noticedHabitUpdateSchema,
} from "@moosa/shared";
import { Hono, type MiddlewareHandler } from "hono";
import { auth } from "../auth";
import type { HabitAsker } from "../lib/habits/phrase";
import { retireNoticed } from "../lib/habits/renotice";
import { answerHabit, noticedHabitsFor } from "../lib/habits/store";
import { refreshLater } from "../lib/moosa/refresh";

/**
 * Habits the AI noticed in the imported history (#46). Shapes:
 * packages/shared/src/habits.ts.
 */

type Env = { Variables: { userId: string } };

export type HabitsDeps = {
	/** SEAM: tests sign in without a session cookie. */
	userId?: (headers: Headers) => Promise<string | null>;
	/** SEAM: tests fake the AI. */
	ask?: HabitAsker;
	answer?: typeof answerHabit;
	refresh?: (userId: string) => void;
	retire?: (userId: string, habitId: string) => void;
};

const sessionUser = async (headers: Headers) =>
	(await auth.api.getSession({ headers }))?.user.id ?? null;

const badRequest = { error: "Something about that request wasn't right." };

const retireLater = (userId: string, habitId: string) =>
	void retireNoticed(userId, habitId);

export function habitsRouter(deps: HabitsDeps = {}) {
	const answer = deps.answer ?? answerHabit;
	const retire = deps.retire ?? retireLater;
	const reload = deps.refresh ?? refreshLater;
	const requireUser: MiddlewareHandler<Env> = async (c, next) => {
		const me = await (deps.userId ?? sessionUser)(c.req.raw.headers);
		if (!me) return c.json({ error: "Unauthorized" }, 401);
		c.set("userId", me);
		await next();
	};

	return new Hono<Env>()
		.use("*", requireUser)
		.post(
			"/noticed",
			zValidator("query", noticedHabitsQuerySchema, (r, c) => {
				if (!r.success) return c.json(badRequest, 400);
			}),
			async (c) => {
				const { refresh } = c.req.valid("query");
				const body: NoticedHabitsResponse = {
					items: await noticedHabitsFor(c.get("userId"), {
						refresh,
						ask: deps.ask,
					}),
				};
				return c.json(body, 200);
			},
		)
		.put(
			"/noticed/:id",
			zValidator("json", noticedHabitUpdateSchema, (r, c) => {
				if (!r.success) return c.json(badRequest, 400);
			}),
			async (c) => {
				const id = idSchema.safeParse(c.req.param("id")).data;
				const item = id
					? await answer(c.get("userId"), id, c.req.valid("json").answer)
					: null;
				if (!item) return c.json({ error: "Habit not found" }, 404);
				retire(c.get("userId"), item.id);
				reload(c.get("userId"));
				const body: NoticedHabitResponse = { item };
				return c.json(body, 200);
			},
		);
}

export const habits = habitsRouter();
