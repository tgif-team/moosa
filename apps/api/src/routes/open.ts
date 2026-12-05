import { zValidator } from "@hono/zod-validator";
import { moosaOpenSchema } from "@moosa/shared";
import { Hono } from "hono";
import { auth } from "../auth";
import { nudgeOnOpen } from "../lib/moosa/open";

/**
 * `POST /moosa/open`: the app came to the front (#147), so Moosa may speak up
 * (30-minute cooldown). The position is in the body, never the URL, because
 * the request logger prints paths; it is used for this pick and not stored.
 */
export function moosaOpenRouter(open: typeof nudgeOnOpen = nudgeOnOpen) {
	return new Hono().post(
		"/open",
		zValidator("json", moosaOpenSchema),
		async (c) => {
			const session = await auth.api.getSession({
				headers: c.req.raw.headers,
			});
			if (!session) return c.json({ error: "Unauthorized" }, 401);
			const { position } = c.req.valid("json");
			open(session.user.id, Date.now(), undefined, position ?? null);
			return c.json({ ok: true }, 202);
		},
	);
}

export const moosaOpen = moosaOpenRouter();
