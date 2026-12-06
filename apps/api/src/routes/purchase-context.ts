import { zValidator } from "@hono/zod-validator";
import { idSchema, putPurchaseContextSchema } from "@moosa/shared";
import { Hono, type MiddlewareHandler } from "hono";
import { z } from "zod";
import { auth } from "../auth";
import {
	type ContextDeps,
	deletePurchaseContext,
	savePurchaseContext,
} from "../lib/purchase-context/service";
import { dayAfterAnswer } from "../lib/review/after-answer";

/**
 * Purchase context (#65), mounted under /api/transactions:
 * PUT /:id/context {kind?, note?, source?} and DELETE /:id/context. Only
 * purchases from today and yesterday (Budapest) take context. The detail
 * GET /api/transactions/:id includes it. "Ask Moosa" (#70) writes through
 * the same `savePurchaseContext` with source "chat"; the check-in mood
 * (#66) is a future input to rough_day. Points: docs/SCORE.md.
 *
 * #102: both answer with `{ context }` plus the purchase's day (date,
 * score, tier, provisional, askAbout, askLeft, askTotal), worked out at
 * once from stored data (`dayAfterAnswer`), so the phone can show the new
 * score without waiting for a review refetch and a new insight.
 */

type Env = { Variables: { userId: string } };

export type PurchaseContextRouteDeps = ContextDeps & {
	/** SEAM: tests sign in without a session cookie. */
	userId?: (headers: Headers) => Promise<string | null>;
};

const sessionUser = async (headers: Headers) =>
	(await auth.api.getSession({ headers }))?.user.id ?? null;

export function purchaseContextRouter(deps: PurchaseContextRouteDeps = {}) {
	const now = deps.now ?? (() => new Date());
	// Auth before validation, so a signed-out client always gets 401.
	const requireUser: MiddlewareHandler<Env> = async (c, next) => {
		const me = await (deps.userId ?? sessionUser)(c.req.raw.headers);
		if (!me) return c.json({ error: "Unauthorized" }, 401);
		c.set("userId", me);
		await next();
	};
	const validId: MiddlewareHandler<Env> = async (c, next) => {
		if (!idSchema.safeParse(c.req.param("id")).success)
			return c.json({ error: "Transaction not found" }, 404);
		await next();
	};

	return new Hono<Env>()
		.use("/:id/context", requireUser, validId)
		.put(
			"/:id/context",
			zValidator("json", putPurchaseContextSchema, (r, c) => {
				if (!r.success)
					return c.json(
						{
							error:
								"Pick an answer or add a few words (up to 280 characters).",
						},
						400,
					);
			}),
			async (c) => {
				const { kind, note, source } = c.req.valid("json");
				const result = await savePurchaseContext(
					c.get("userId"),
					c.req.param("id"),
					{ kind, note },
					source ?? "transaction",
					deps,
				);
				if (!result.ok) return c.json({ error: result.error }, result.status);
				const day = await dayAfterAnswer(c.get("userId"), result.date, now());
				return c.json({ context: result.context, ...day }, 200);
			},
		)
		.delete(
			"/:id/context",
			// #265: the deck's Undo removes a late answer at any age.
			zValidator("query", z.object({ source: z.literal("later").optional() })),
			async (c) => {
				const result = await deletePurchaseContext(
					c.get("userId"),
					c.req.param("id"),
					{
						...deps,
						source: c.req.valid("query").source,
					},
				);
				if (!result.ok) return c.json({ error: result.error }, result.status);
				const day = await dayAfterAnswer(c.get("userId"), result.date, now());
				// A kept (emptied) late row still reads as no answer to the phone.
				return c.json({ context: null, ...day }, 200);
			},
		);
}

export const purchaseContextRoutes = purchaseContextRouter();
