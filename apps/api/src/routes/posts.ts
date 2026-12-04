import { zValidator } from "@hono/zod-validator";
import { db, posts as postsTable } from "@moosa/db";
import { createPostSchema } from "@moosa/shared";
import { Hono } from "hono";

export const posts = new Hono()
	.get("/", async (c) => c.json(await db.select().from(postsTable)))
	.post("/", zValidator("json", createPostSchema), async (c) => {
		const [row] = await db
			.insert(postsTable)
			.values(c.req.valid("json"))
			.returning();
		return c.json(row, 201);
	});
