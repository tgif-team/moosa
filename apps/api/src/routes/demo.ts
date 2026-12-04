import { seedUser } from "@moosa/db";
import { Hono } from "hono";
import { auth } from "../auth";

export const demo = new Hono().post("/reset", async (c) => {
	const session = await auth.api.getSession({ headers: c.req.raw.headers });
	if (!session) return c.json({ error: "Unauthorized" }, 401);
	return c.json(await seedUser(session.user.id));
});
