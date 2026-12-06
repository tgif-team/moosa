import { zValidator } from "@hono/zod-validator";
import { seedVersionOf } from "@moosa/db";
import {
	demoGymSchema,
	demoNudgeNowSchema,
	demoNudgeSchema,
} from "@moosa/shared";
import { Hono } from "hono";
import { auth } from "../auth";
import { seedDemo } from "../lib/demo-seed";
import { gymPush } from "../lib/gym/schedule";
import { membershipOf, resetWeekForDemo } from "../lib/gym/store";
import { currentWeek } from "../lib/gym/week";
import { demoMoment } from "../lib/moosa/demo-moment";
import { demoNudge } from "../lib/moosa/nudges";
import { pushToUser } from "../lib/moosa/push";
import { speak } from "../lib/moosa/speak";
import { addDays } from "../lib/score/util";

export const demo = new Hono()
	.post("/reset", async (c) => {
		const session = await auth.api.getSession({ headers: c.req.raw.headers });
		if (!session) return c.json({ error: "Unauthorized" }, 401);
		return c.json(
			await seedDemo(session.user.id, seedVersionOf(c.req.query("seed"))),
		);
	})
	.post("/nudge", zValidator("json", demoNudgeSchema), async (c) => {
		const session = await auth.api.getSession({ headers: c.req.raw.headers });
		if (!session) return c.json({ error: "Unauthorized" }, 401);
		const body = c.req.valid("json");
		const at = body.at
			? new Date(body.at)
			: body.moment === "tuesday"
				? demoMoment(new Date())
				: new Date();
		const force = !!body.force;
		return c.json(
			await speak(
				session.user.id,
				{ type: "demo", at: at.toISOString(), forced: force },
				{ at, force, position: body.position },
			),
		);
	})
	// #272 "Play Tuesday": the next pattern window's nudge, for the phone to
	// schedule as a local notification in a few seconds.
	.post("/nudge-now", zValidator("json", demoNudgeNowSchema), async (c) => {
		const session = await auth.api.getSession({ headers: c.req.raw.headers });
		if (!session) return c.json({ error: "Unauthorized" }, 401);
		const { inSeconds } = c.req.valid("json");
		const notification = await demoNudge(session.user.id, inSeconds);
		return c.json({ notification });
	})
	// The weekly gym question (#145) now, without waiting for Sunday 19:00.
	// It skips the clock and the daily nudge limit, like `force` above, but
	// still needs a gym membership in the purchases.
	.post("/gym", zValidator("json", demoGymSchema), async (c) => {
		const session = await auth.api.getSession({ headers: c.req.raw.headers });
		if (!session) return c.json({ error: "Unauthorized" }, 401);
		const userId = session.user.id;
		const { inSeconds = 0, primeStreak = false } = c.req.valid("json");
		const now = new Date();
		const week = currentWeek(now);
		const membership = await membershipOf(userId, now);
		if (!membership.potentiallyTrains)
			return c.json({ asked: false, week, reason: "no_membership" }, 200);
		await resetWeekForDemo(
			userId,
			week,
			primeStreak ? [addDays(week, -7), addDays(week, -14)] : [],
			now,
		);
		const send = () => pushToUser(userId, gymPush(week));
		if (inSeconds > 0) {
			setTimeout(() => void send(), inSeconds * 1000);
			return c.json({ asked: true, week, pushInSeconds: inSeconds }, 200);
		}
		return c.json({ asked: true, week, devices: await send() }, 200);
	});
