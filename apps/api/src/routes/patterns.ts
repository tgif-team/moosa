import { zValidator } from "@hono/zod-validator";
import {
	idSchema,
	patternGoalInputSchema,
	patternVerdictInputSchema,
} from "@moosa/shared";
import { Hono, type MiddlewareHandler } from "hono";
import { auth } from "../auth";
import { refreshLater } from "../lib/moosa/refresh";
import { patternService } from "../lib/patterns/default";
import type { PatternService } from "../lib/patterns/service";

type Env = { Variables: { userId: string } };

type UserIdOf = (headers: Headers) => Promise<string | undefined>;

const sessionUser: UserIdOf = async (headers) =>
	(await auth.api.getSession({ headers }))?.user.id;

const notFound = { error: "Pattern not found" };

export function patternsRoute(
	service: PatternService,
	userIdOf: UserIdOf = sessionUser,
	refresh: (userId: string) => void = refreshLater,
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
		.get("/", async (c) => c.json(await service.list(c.get("userId"))))
		.get("/:id/draft", async (c) => {
			const id = idSchema.safeParse(c.req.param("id")).data;
			if (!id) return c.json(notFound, 404);
			const result = await service.draft(c.get("userId"), id);
			return result ? c.json(result) : c.json(notFound, 404);
		})
		.post(
			"/:id/verdict",
			zValidator("json", patternVerdictInputSchema),
			async (c) => {
				const id = idSchema.safeParse(c.req.param("id")).data;
				if (!id) return c.json(notFound, 404);
				const result = await service.verdict(
					c.get("userId"),
					id,
					c.req.valid("json").verdict,
				);
				if (!result) return c.json(notFound, 404);
				refresh(c.get("userId"));
				return c.json(result);
			},
		)
		.delete("/:id/verdict", async (c) => {
			const id = idSchema.safeParse(c.req.param("id")).data;
			if (!id || !(await service.clearVerdict(c.get("userId"), id)))
				return c.json(notFound, 404);
			refresh(c.get("userId"));
			return c.body(null, 204);
		})
		.post(
			"/:id/goal",
			zValidator("json", patternGoalInputSchema),
			async (c) => {
				const id = idSchema.safeParse(c.req.param("id")).data;
				if (!id) return c.json(notFound, 404);
				const result = await service.saveGoal(
					c.get("userId"),
					id,
					c.req.valid("json"),
				);
				return result ? c.json(result, 201) : c.json(notFound, 404);
			},
		);
}

export const patterns = patternsRoute(patternService);
