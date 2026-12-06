import { zValidator } from "@hono/zod-validator";
import {
	addPlanSpendSchema,
	answerSuggestionSchema,
	daysQuerySchema,
	setPlanItemSchema,
} from "@moosa/shared";
import { type Context, Hono, type MiddlewareHandler } from "hono";
import { z } from "zod";
import { auth } from "../auth";
import {
	addPlanSpend,
	answerSuggestion,
	PlanError,
	readDayPlan,
	removePlanItem,
	setDayPlan,
	setPlanItem,
} from "../lib/days/plan";
import { type DaysService, daysService } from "../lib/days/service";

type Env = { Variables: { userId: string } };

type UserIdOf = (headers: Headers) => Promise<string | undefined>;

const sessionUser: UserIdOf = async (headers) =>
	(await auth.api.getSession({ headers }))?.user.id;

/** The plan functions the routes call (the same Ask Moosa's tools use, #262). */
export type PlanApi = {
	read: typeof readDayPlan;
	set: typeof setDayPlan;
	setItem: typeof setPlanItem;
	removeItem: typeof removePlanItem;
	addSpend: typeof addPlanSpend;
	answer: typeof answerSuggestion;
};

const planApi: PlanApi = {
	read: (u, d) => readDayPlan(u, d),
	set: (u, d) => setDayPlan(u, d),
	setItem: (u, d, i, e) => setPlanItem(u, d, i, e),
	removeItem: (u, d, i) => removePlanItem(u, d, i),
	addSpend: (u, d, x) => addPlanSpend(u, d, x),
	answer: (u, d, x) => answerSuggestion(u, d, x),
};

const dateParam = z.object({
	date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});
const itemParam = dateParam.extend({ id: z.string().min(1).max(80) });
const badIf = (r: { success: boolean }, c: Context) =>
	r.success
		? undefined
		: c.json({ error: "Something about that request wasn't right." }, 400);

/** "Your days" (#239): the days side by side, what each connection gave, and day plans (#268). */
export function daysRoute(
	service: DaysService = daysService,
	userIdOf: UserIdOf = sessionUser,
	plan: PlanApi = planApi,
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
			if (err instanceof PlanError)
				return c.json({ error: err.message }, err.status);
			// Never the error itself: database errors can quote event titles.
			console.error(`days request failed: ${err.name}`);
			return c.json({ error: "Your days could not be loaded." }, 500);
		})
		.get("/", zValidator("query", daysQuerySchema), async (c) =>
			c.json(await service.days(c.get("userId"), c.req.valid("query"))),
		)
		.get("/sources", async (c) =>
			c.json(await service.sources(c.get("userId"))),
		)
		.get("/plan/:date", zValidator("param", dateParam, badIf), async (c) =>
			c.json(await plan.read(c.get("userId"), c.req.valid("param").date)),
		)
		.post(
			"/plan/:date",
			zValidator("param", dateParam, badIf),
			zValidator("json", z.object({}).strict(), badIf),
			async (c) =>
				c.json(await plan.set(c.get("userId"), c.req.valid("param").date)),
		)
		.patch(
			"/plan/:date/items/:id",
			zValidator("param", itemParam, badIf),
			zValidator("json", setPlanItemSchema, badIf),
			async (c) => {
				const { date, id } = c.req.valid("param");
				return c.json(
					await plan.setItem(
						c.get("userId"),
						date,
						id,
						c.req.valid("json").expected,
					),
				);
			},
		)
		.delete(
			"/plan/:date/items/:id",
			zValidator("param", itemParam, badIf),
			async (c) => {
				const { date, id } = c.req.valid("param");
				return c.json(await plan.removeItem(c.get("userId"), date, id));
			},
		)
		.post(
			"/plan/:date/spend",
			zValidator("param", dateParam, badIf),
			zValidator("json", addPlanSpendSchema, badIf),
			async (c) =>
				c.json(
					await plan.addSpend(
						c.get("userId"),
						c.req.valid("param").date,
						c.req.valid("json"),
					),
				),
		)
		.post(
			"/plan/:date/suggestion",
			zValidator("param", dateParam, badIf),
			zValidator("json", answerSuggestionSchema, badIf),
			async (c) =>
				c.json(
					await plan.answer(
						c.get("userId"),
						c.req.valid("param").date,
						c.req.valid("json"),
					),
				),
		);
}

export const days = daysRoute();
