import { zValidator } from "@hono/zod-validator";
import { and, db, eq, localDate, goals as table } from "@moosa/db";
import {
	type CreateGoal,
	createGoalSchema,
	type Goal,
	goalInputSchema,
	goalSchema,
	idSchema,
} from "@moosa/shared";
import { Hono } from "hono";
import { auth } from "../auth";
import { draftGoals } from "../lib/goal-draft";

type Row = typeof table.$inferSelect;

// `type` and `originalWords` are columns; every other field lives in `details`.
const toRow = ({ type, originalWords, ...details }: CreateGoal) => ({
	type,
	originalWords,
	details,
});

const toWire = (row: Row) =>
	goalSchema.safeParse({
		...row.details,
		id: row.id,
		type: row.type,
		originalWords: row.originalWords,
	});

const userId = async (headers: Headers) =>
	(await auth.api.getSession({ headers }))?.user.id;

const mine = (user: string, goal: string) =>
	and(eq(table.id, goal), eq(table.userId, user));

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
		return c.json(await draftGoals(text, localDate(new Date())));
	})
	.post("/", zValidator("json", createGoalSchema), async (c) => {
		const me = await userId(c.req.raw.headers);
		if (!me) return c.json({ error: "Unauthorized" }, 401);
		const [row] = await db
			.insert(table)
			.values({ ...toRow(c.req.valid("json")), userId: me })
			.returning();
		return c.json(toWire(row as Row).data as Goal, 201);
	})
	.patch("/:id", zValidator("json", createGoalSchema), async (c) => {
		const me = await userId(c.req.raw.headers);
		if (!me) return c.json({ error: "Unauthorized" }, 401);
		const id = idSchema.safeParse(c.req.param("id")).data;
		if (!id) return c.json(notFound, 404);
		const [row] = await db
			.update(table)
			.set(toRow(c.req.valid("json")))
			.where(mine(me, id))
			.returning();
		if (!row) return c.json(notFound, 404);
		return c.json(toWire(row).data as Goal);
	})
	.delete("/:id", async (c) => {
		const me = await userId(c.req.raw.headers);
		if (!me) return c.json({ error: "Unauthorized" }, 401);
		const id = idSchema.safeParse(c.req.param("id")).data;
		if (!id) return c.json(notFound, 404);
		const [row] = await db.delete(table).where(mine(me, id)).returning();
		if (!row) return c.json(notFound, 404);
		return c.body(null, 204);
	});
