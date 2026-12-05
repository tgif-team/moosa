import { zValidator } from "@hono/zod-validator";
import {
	type PurchaseCheckResponse,
	purchaseCheckParamsSchema,
	purchaseCheckRequestSchema,
	reflectionSchema,
	reflectionsQuerySchema,
} from "@moosa/shared";
import { type Context, Hono, type MiddlewareHandler } from "hono";
import { auth } from "../auth";
import { confirmedHabitsOn } from "../lib/habits/store";
import { loadNow } from "../lib/moosa/now";
import { speakLater } from "../lib/moosa/speak";
import { getUserGoals } from "../lib/pause/goals";
import { buildPauseQuestion, withTimeout } from "../lib/pause/question";
import { loadRoom } from "../lib/pause/room";
import {
	inferCategory,
	matchGoals,
	normalizeSite,
	similarHistory,
} from "../lib/pause/rules";
import {
	createCheck,
	findOwnCheck,
	insertReflection,
	listChecks,
	loadSimilarHistory,
} from "../lib/pause/store";
import { aiUsesPurchaseDetails } from "../lib/settings";

type Env = { Variables: { userId: string } };

// Auth before validation, so a signed-out client always gets 401.
const requireUser: MiddlewareHandler<Env> = async (c, next) => {
	const session = await auth.api.getSession({ headers: c.req.raw.headers });
	if (!session) return c.json({ error: "Unauthorized" }, 401);
	c.set("userId", session.user.id);
	await next();
};

// zod errors as a short, readable 400.
const invalid = (
	r: {
		success: boolean;
		target: string;
		error?: { issues: { path: PropertyKey[]; message: string }[] };
	},
	c: Context,
) => {
	if (!r.success)
		return c.json(
			{
				error: `Invalid ${r.target}`,
				issues: (r.error?.issues ?? []).map((i) => ({
					path: i.path.map(String).join("."),
					message: i.message,
				})),
			},
			400,
		);
};

// Route-level size caps on top of the shared contract.
const checkBody = purchaseCheckRequestSchema.superRefine((b, ctx) => {
	if (b.site.length > 255)
		ctx.addIssue({ code: "custom", path: ["site"], message: "Too long" });
	if (b.pageTitle.length > 500)
		ctx.addIssue({ code: "custom", path: ["pageTitle"], message: "Too long" });
	if (b.items.length > 50)
		ctx.addIssue({ code: "custom", path: ["items"], message: "Max 50 items" });
	b.items.forEach((it, i) => {
		if (it.name.length > 300)
			ctx.addIssue({
				code: "custom",
				path: ["items", i, "name"],
				message: "Too long",
			});
	});
});

export const purchaseCheck = new Hono<Env>()
	.use("*", requireUser)
	.post("/", zValidator("json", checkBody, invalid), async (c) => {
		const userId = c.get("userId");
		const body = c.req.valid("json");
		const site = normalizeSite(body.site);
		const itemNames = body.items.map((i) => i.name);
		const { category, tags } = inferCategory(site, itemNames, body.pageTitle);
		const [goals, history, ai, now] = await Promise.all([
			getUserGoals(userId),
			loadSimilarHistory(userId, category, site),
			aiUsesPurchaseDetails(userId),
			withTimeout(loadNow(userId, new Date()), 500),
		]);
		const room = await withTimeout(
			loadRoom(userId, matchGoals(tags, goals), body.total),
			500,
		).catch(() => null);
		// Off: the rules' question, and nothing goes to the AI. A habit tied
		// to another weekday is left out, so it is never quoted on the wrong
		// day (#188).
		const knownHabits = ai ? await confirmedHabitsOn(userId, new Date()) : [];
		const q = await buildPauseQuestion(
			{
				room,
				site,
				itemNames,
				pageTitle: body.pageTitle,
				total: body.total,
				goals,
				history,
				knownHabits,
				day: now
					? {
							longDay: now.similar.longDay,
							deadlineWithin48h: now.context.deadlineWithin48h,
						}
					: undefined,
			},
			{ ai },
		);
		const row = await createCheck(userId, site, body, q);
		const res: PurchaseCheckResponse = {
			checkId: row.id,
			alignment: q.alignment,
			question: q.question,
			goalWords: q.goalWords,
			roomLine: q.roomLine ?? null,
			keptLine: q.keptLine ?? null,
			lastReasons: similarHistory(history, category, site)
				.filter((h) => h.reason)
				.slice(0, 2)
				.map((h) => ({ reason: h.reason as string, decision: h.decision })),
		};
		return c.json(res, 201);
	})
	.post(
		"/:id/reflection",
		zValidator("param", purchaseCheckParamsSchema, invalid),
		zValidator("json", reflectionSchema, invalid),
		async (c) => {
			const userId = c.get("userId");
			const { id } = c.req.valid("param");
			const body = c.req.valid("json");
			if (body.checkId !== id)
				return c.json({ error: "checkId in the body must match the URL" }, 400);
			if (!(await findOwnCheck(userId, id)))
				return c.json({ error: "Purchase check not found" }, 404);
			const saved = await insertReflection(
				userId,
				id,
				body.reason,
				body.decision,
			);
			if (!saved)
				return c.json({ error: "This pause already has a reflection" }, 409);
			speakLater(userId, { type: "reflection", checkId: id });
			return c.json(saved, 201);
		},
	);

export const reflections = new Hono<Env>()
	.use("*", requireUser)
	.get("/", zValidator("query", reflectionsQuerySchema, invalid), async (c) => {
		const q = c.req.valid("query");
		return c.json(
			await listChecks(c.get("userId"), {
				...q,
				site: q.site ? normalizeSite(q.site) : undefined,
			}),
		);
	});
