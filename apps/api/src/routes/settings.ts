import { zValidator } from "@hono/zod-validator";
import {
	type PrivacySettings,
	privacySettingsUpdateSchema,
} from "@moosa/shared";
import { Hono, type MiddlewareHandler } from "hono";
import { auth } from "../auth";
import { privacySettings, savePrivacySettings } from "../lib/settings";

/**
 * The user's settings. GET /api/settings/privacy:
 * { aiUsesPurchaseDetails: boolean, aiUsesCalendar: boolean }, both on by
 * default. PUT takes either or both and returns all of them.
 */

type Env = { Variables: { userId: string } };

export type SettingsDeps = {
	/** SEAM: tests sign in without a session cookie. */
	userId?: (headers: Headers) => Promise<string | null>;
};

const sessionUser = async (headers: Headers) =>
	(await auth.api.getSession({ headers }))?.user.id ?? null;

export function settingsRouter(deps: SettingsDeps = {}) {
	const requireUser: MiddlewareHandler<Env> = async (c, next) => {
		const me = await (deps.userId ?? sessionUser)(c.req.raw.headers);
		if (!me) return c.json({ error: "Unauthorized" }, 401);
		c.set("userId", me);
		await next();
	};

	return new Hono<Env>()
		.use("*", requireUser)
		.get("/privacy", async (c) => {
			const body: PrivacySettings = await privacySettings(c.get("userId"));
			return c.json(body, 200);
		})
		.put(
			"/privacy",
			zValidator("json", privacySettingsUpdateSchema, (r, c) => {
				if (!r.success)
					return c.json(
						{
							error:
								"Send aiUsesPurchaseDetails or aiUsesCalendar as true or false.",
						},
						400,
					);
			}),
			async (c) => {
				const body: PrivacySettings = await savePrivacySettings(
					c.get("userId"),
					c.req.valid("json"),
				);
				return c.json(body, 200);
			},
		);
}

export const settings = settingsRouter();
