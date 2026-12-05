import { db, desc, eq, purchaseChecks, session } from "@moosa/db";
import type { MoosPauseStatus } from "@moosa/shared";
import { Hono, type MiddlewareHandler } from "hono";
import { auth } from "../auth";
import { extensionSignedIn } from "../lib/pause/extension";

/**
 * GET /api/moospause (#142): is the MoosPause extension signed in to this
 * account, and when did it last pause a checkout. Read from the sign-in
 * sessions and the pauses; see lib/pause/extension.ts.
 */

type Env = { Variables: { userId: string } };

export type MoosPauseDeps = {
	/** SEAM: tests sign in without a session cookie. */
	userId?: (headers: Headers) => Promise<string | null>;
};

const sessionUser = async (headers: Headers) =>
	(await auth.api.getSession({ headers }))?.user.id ?? null;

export function moosPauseRouter(deps: MoosPauseDeps = {}) {
	const requireUser: MiddlewareHandler<Env> = async (c, next) => {
		const me = await (deps.userId ?? sessionUser)(c.req.raw.headers);
		if (!me) return c.json({ error: "Unauthorized" }, 401);
		c.set("userId", me);
		await next();
	};

	return new Hono<Env>().use("*", requireUser).get("/", async (c) => {
		const me = c.get("userId");
		const [sessions, last] = await Promise.all([
			db
				.select({
					userAgent: session.userAgent,
					expiresAt: session.expiresAt,
				})
				.from(session)
				.where(eq(session.userId, me)),
			db
				.select({ at: purchaseChecks.createdAt })
				.from(purchaseChecks)
				.where(eq(purchaseChecks.userId, me))
				.orderBy(desc(purchaseChecks.createdAt))
				.limit(1),
		]);
		const body: MoosPauseStatus = {
			signedIn: extensionSignedIn(sessions),
			lastPauseAt: last[0]?.at.toISOString() ?? null,
		};
		return c.json(body, 200);
	});
}

export const moospause = moosPauseRouter();
