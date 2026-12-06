import { zValidator } from "@hono/zod-validator";
import { db, localDate } from "@moosa/db";
import { createGoalSchema, goalInputSchema, idSchema } from "@moosa/shared";
import { Hono } from "hono";
import { auth } from "../auth";
import { draftGoals } from "../lib/goal-draft";
import { goalProgress } from "../lib/goal-progress";
import { sizeGoal } from "../lib/goal-size";
import { addGoal, removeGoal, toWire, updateGoal } from "../lib/goals";

const userId = async (headers: Headers) =>
	(await auth.api.getSession({ headers }))?.user.id;

const notFound = { error: "Goal not found" };

export const goals = new Hono()
	.get("/", async (c) => {
		const me = await userId(c.req.raw.headers);
		if (!me) return c.json({ error: "Unauthorized" }, 401);
		const rows = await db.query.goals.findMany({
			where: (g, { eq }) => eq(g.userId, me),
			orderBy: (g, { asc }) => asc(g.createdAt),
		});
		// A row that no longer matches the schema is skipped, not an error.
		return c.json(
			rows.flatMap((row) => {
				const goal = toWire(row);
				return goal.success ? [goal.data] : [];
			}),
		);
	})
	// Drafts only; nothing is saved until the user confirms with POST "/".
	.post("/draft", zValidator("json", goalInputSchema), async (c) => {
		const me = await userId(c.req.raw.headers);
		if (!me) return c.json({ error: "Unauthorized" }, 401);
		const { text } = c.req.valid("json");
		return c.json(
			await draftGoals(text, localDate(new Date()), [], (goal, usualSaid) =>
				sizeGoal(me, goal, { usualSaid }),
			),
		);
	})
	// #240: where each goal stands this period, for the Goals tab.
	.get("/progress", async (c) => {
		const me = await userId(c.req.raw.headers);
		if (!me) return c.json({ error: "Unauthorized" }, 401);
		return c.json(await goalProgress(me));
	})
	.post("/", zValidator("json", createGoalSchema), async (c) => {
		const me = await userId(c.req.raw.headers);
		if (!me) return c.json({ error: "Unauthorized" }, 401);
		return c.json(await addGoal(me, c.req.valid("json")), 201);
	})
	.patch("/:id", zValidator("json", createGoalSchema), async (c) => {
		const me = await userId(c.req.raw.headers);
		if (!me) return c.json({ error: "Unauthorized" }, 401);
		const id = idSchema.safeParse(c.req.param("id")).data;
		if (!id) return c.json(notFound, 404);
		const goal = await updateGoal(me, id, c.req.valid("json"));
		if (!goal) return c.json(notFound, 404);
		return c.json(goal);
	})
	.delete("/:id", async (c) => {
		const me = await userId(c.req.raw.headers);
		if (!me) return c.json({ error: "Unauthorized" }, 401);
		const id = idSchema.safeParse(c.req.param("id")).data;
		if (!id) return c.json(notFound, 404);
		if (!(await removeGoal(me, id))) return c.json(notFound, 404);
		return c.body(null, 204);
	});
