// The Money feed (#267): a month of the thread, search and filters, one
// item's detail, and sorting a purchase from its detail sheet.
import { zValidator } from "@hono/zod-validator";
import {
	feedQuerySchema,
	feedSearchQuerySchema,
	idSchema,
	recategoriseSchema,
} from "@moosa/shared";
import { Hono } from "hono";
import { auth } from "../auth";
import { refreshLater } from "../lib/moosa/refresh";
import {
	feedDetail,
	feedMonth,
	feedSearch,
	recategorise,
} from "../lib/period/feed";
import { todayIn } from "../lib/review/dates";

const userId = async (headers: Headers) =>
	(await auth.api.getSession({ headers }))?.user.id;

export const feed = new Hono()
	.get("/", zValidator("query", feedQuerySchema), async (c) => {
		const me = await userId(c.req.raw.headers);
		if (!me) return c.json({ error: "Unauthorized" }, 401);
		const today = todayIn(new Date());
		return c.json(await feedMonth(me, c.req.valid("query").month, today));
	})
	.get("/search", zValidator("query", feedSearchQuerySchema), async (c) => {
		const me = await userId(c.req.raw.headers);
		if (!me) return c.json({ error: "Unauthorized" }, 401);
		const today = todayIn(new Date());
		return c.json(await feedSearch(me, c.req.valid("query"), today));
	})
	.get("/:id", async (c) => {
		const me = await userId(c.req.raw.headers);
		if (!me) return c.json({ error: "Unauthorized" }, 401);
		const id = c.req.param("id");
		if (!idSchema.safeParse(id).success)
			return c.json({ error: "Not found" }, 404);
		const out = await feedDetail(me, id, todayIn(new Date()));
		return out ? c.json(out) : c.json({ error: "Not found" }, 404);
	})
	.put("/:id/category", zValidator("json", recategoriseSchema), async (c) => {
		const me = await userId(c.req.raw.headers);
		if (!me) return c.json({ error: "Unauthorized" }, 401);
		const id = c.req.param("id");
		if (!idSchema.safeParse(id).success)
			return c.json({ error: "Not found" }, 404);
		const { category, scope } = c.req.valid("json");
		if (!(await recategorise(me, id, category, scope)))
			return c.json({ error: "Not found" }, 404);
		refreshLater(me);
		const out = await feedDetail(me, id, todayIn(new Date()));
		return c.json(out);
	});
