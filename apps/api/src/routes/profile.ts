import { zValidator } from "@hono/zod-validator";
import { db, userActivities } from "@moosa/db";
import {
	ACTIVITY_LIMITS,
	type ActivitiesResponse,
	activitiesSchema,
} from "@moosa/shared";
import { Hono } from "hono";
import { auth } from "../auth";
import { knowsFor } from "../lib/knows";

const userId = async (headers: Headers) =>
	(await auth.api.getSession({ headers }))?.user.id;

const validate = zValidator("json", activitiesSchema, (result, c) => {
	if (!result.success)
		return c.json(
			{
				error: `Pick up to ${ACTIVITY_LIMITS.maxChips} activities (each up to ${ACTIVITY_LIMITS.maxChipLength} characters) and keep the note under ${ACTIVITY_LIMITS.maxNote} characters.`,
				code: "bad_request",
			},
			400,
		);
});

export const profile = new Hono()
	.get("/knows", async (c) => {
		const me = await userId(c.req.raw.headers);
		if (!me) return c.json({ error: "Unauthorized" }, 401);
		return c.json(await knowsFor(me));
	})
	.get("/activities", async (c) => {
		const me = await userId(c.req.raw.headers);
		if (!me) return c.json({ error: "Unauthorized" }, 401);
		const row = await db.query.userActivities.findFirst({
			where: (a, { eq }) => eq(a.userId, me),
		});
		const body: ActivitiesResponse = {
			chips: row?.chips ?? [],
			note: row?.note ?? "",
			updatedAt: row?.updatedAt.toISOString() ?? null,
		};
		return c.json(body);
	})
	.put("/activities", validate, async (c) => {
		const me = await userId(c.req.raw.headers);
		if (!me) return c.json({ error: "Unauthorized" }, 401);
		const { chips, note } = c.req.valid("json");
		const updatedAt = new Date();
		await db
			.insert(userActivities)
			.values({ userId: me, chips, note, updatedAt })
			.onConflictDoUpdate({
				target: userActivities.userId,
				set: { chips, note, updatedAt },
			});
		const body: ActivitiesResponse = {
			chips,
			note,
			updatedAt: updatedAt.toISOString(),
		};
		return c.json(body);
	});
