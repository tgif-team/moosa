import { db } from "@moosa/db";
import { Hono } from "hono";
import { auth } from "../auth";

export const users = new Hono().get("/", async (c) => {
	const session = await auth.api.getSession({ headers: c.req.raw.headers });
	if (!session) return c.json({ error: "Unauthorized" }, 401);
	const ids = (c.req.query("ids") ?? "").split(",").filter(Boolean);
	if (ids.length > 200)
		return c.json({ error: "Pass at most 200 comma-separated ids" }, 400);
	return c.json(
		await db.query.user.findMany({
			columns: { id: true, name: true, image: true },
			where: ids.length ? (u, { inArray }) => inArray(u.id, ids) : undefined,
			orderBy: (u, { asc }) => asc(u.name),
			limit: 200,
		}),
	);
});
