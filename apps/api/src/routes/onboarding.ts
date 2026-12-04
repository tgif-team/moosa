import { zValidator } from "@hono/zod-validator";
import { db, eq, goals, sql, userOnboarding } from "@moosa/db";
import { type OnboardingState, onboardingUpdateSchema } from "@moosa/shared";
import { Hono } from "hono";
import { auth } from "../auth";
import {
	applyUpdate,
	completeError,
	completeValues,
	type ElsewhereAnswers,
	toState,
} from "../lib/onboarding";

const userId = async (headers: Headers) =>
	(await auth.api.getSession({ headers }))?.user.id;

const validate = zValidator("json", onboardingUpdateSchema, (result, c) => {
	if (!result.success)
		return c.json(
			{
				error:
					"Send typicalSpending, leftOver or step, each one of the listed options (or null to clear an answer).",
				code: "bad_request",
			},
			400,
		);
});

const findRow = (me: string) =>
	db.query.userOnboarding.findFirst({ where: (o, { eq }) => eq(o.userId, me) });

// Goals and the "normal week" chips are owned by their own routes; read only.
async function elsewhere(me: string): Promise<ElsewhereAnswers> {
	const [goalCount] = await db
		.select({ n: sql<number>`count(*)::int` })
		.from(goals)
		.where(eq(goals.userId, me));
	const activities = await db.query.userActivities.findFirst({
		where: (a, { eq }) => eq(a.userId, me),
		columns: { userId: true },
	});
	return { goals: goalCount?.n ?? 0, hasActivities: Boolean(activities) };
}

async function state(me: string): Promise<OnboardingState> {
	const [row, other] = await Promise.all([findRow(me), elsewhere(me)]);
	return toState(row, other);
}

/** Issue #12: where the user is in onboarding, and the answers kept here. */
export const onboarding = new Hono()
	.get("/", async (c) => {
		const me = await userId(c.req.raw.headers);
		if (!me) return c.json({ error: "Unauthorized" }, 401);
		return c.json(await state(me));
	})
	.put("/", validate, async (c) => {
		const me = await userId(c.req.raw.headers);
		if (!me) return c.json({ error: "Unauthorized" }, 401);
		const set = applyUpdate(await findRow(me), c.req.valid("json"), new Date());
		await db
			.insert(userOnboarding)
			.values({ userId: me, ...set })
			.onConflictDoUpdate({ target: userOnboarding.userId, set });
		return c.json(await state(me));
	})
	.post("/complete", async (c) => {
		const me = await userId(c.req.raw.headers);
		if (!me) return c.json({ error: "Unauthorized" }, 401);
		const error = completeError(await elsewhere(me));
		if (error) return c.json({ error, code: "no_goal" }, 409);
		const set = completeValues(await findRow(me), new Date());
		await db
			.insert(userOnboarding)
			.values({ userId: me, ...set })
			.onConflictDoUpdate({ target: userOnboarding.userId, set });
		return c.json(await state(me));
	});
