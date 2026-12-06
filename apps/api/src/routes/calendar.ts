import { zValidator } from "@hono/zod-validator";
import {
	addCalendarSourceSchema,
	CALENDAR_LIMITS,
	type CalendarError,
	createDayEventSchema,
	deviceSyncSchema,
	idSchema,
} from "@moosa/shared";
import { Hono, type MiddlewareHandler } from "hono";
import { bodyLimit } from "hono/body-limit";
import { HTTPException } from "hono/http-exception";
import { auth } from "../auth";
import { fromDevice } from "../lib/calendar/events";
import {
	CalendarFetchError,
	type CalendarFetcher,
	fetchCalendar,
} from "../lib/calendar/fetch";
import {
	addLink,
	deleteSource,
	getSource,
	linkSources,
	listSources,
	sameLink,
	sourceWire,
	syncDevice,
	syncLink,
} from "../lib/calendar/store";
import {
	addDayEvent,
	defaultPlanDeps,
	deleteDayEvent,
	PlanError,
} from "../lib/days/plan";

/**
 * Calendar connection (#40). The phone pushes its calendar to
 * /device-sync; calendar links are fetched by the server. Shapes and
 * limits: packages/shared/src/calendar.ts.
 */

const bad = (code: CalendarError["code"], error: string): CalendarError => ({
	code,
	error,
});

const MSG = {
	badRequest: "Something about that request wasn't right. Please try again.",
	tooManyEvents: `Too many calendar events at once (max ${CALENDAR_LIMITS.maxEvents}).`,
	tooMany: `You can connect up to ${CALENDAR_LIMITS.maxLinkSources} calendar links. Remove one first.`,
	notFound: "Calendar not found",
} as const;

type Env = { Variables: { userId: string } };

const sessionUser = async (headers: Headers) =>
	(await auth.api.getSession({ headers }))?.user.id;

export type CalendarDeps = {
	/** SEAM: production uses the SSRF-guarded `fetchCalendar`; tests inject one that may reach a local fixture server. */
	fetchCalendar: CalendarFetcher;
	now: () => Date;
	/** SEAM: tests name the signed-in user. */
	userId?: (headers: Headers) => Promise<string | undefined>;
};

const fetchError = (e: unknown) => {
	if (e instanceof CalendarFetchError) return bad(e.code, e.message);
	throw e;
};

export function calendarRouter(
	deps: CalendarDeps = { fetchCalendar, now: () => new Date() },
) {
	const userIdOf = deps.userId ?? sessionUser;
	// Auth before body limits and validation, so a signed-out client always gets 401.
	const requireUser: MiddlewareHandler<Env> = async (c, next) => {
		const userId = await userIdOf(c.req.raw.headers);
		if (!userId) return c.json({ error: "Unauthorized" }, 401);
		c.set("userId", userId);
		await next();
	};
	return (
		new Hono<Env>()
			.use("*", requireUser)
			.onError((err, c) => {
				if (err instanceof PlanError)
					return c.json(bad("bad_request", err.message), 400);
				if (err instanceof HTTPException && err.status < 500)
					return c.json(bad("bad_request", MSG.badRequest), 400);
				// Never the error itself: database errors quote the event titles.
				console.error(`calendar request failed: ${err.name}`);
				return c.json(
					{
						error:
							"Something went wrong on our side. Please try again in a minute.",
					},
					500,
				);
			})
			.post(
				"/device-sync",
				bodyLimit({
					maxSize: 2 * 1024 * 1024,
					onError: (c) => c.json(bad("too_large", MSG.tooManyEvents), 400),
				}),
				zValidator("json", deviceSyncSchema, (result, c) => {
					if (result.success) return;
					const tooMany = result.error.issues.some(
						(i) => i.code === "too_big" && i.path.length === 1,
					);
					return c.json(
						tooMany
							? bad("too_large", MSG.tooManyEvents)
							: bad("bad_request", MSG.badRequest),
						400,
					);
				}),
				async (c) => {
					const me = c.get("userId");
					const now = deps.now();
					const events = fromDevice(c.req.valid("json").events, now);
					return c.json({ source: await syncDevice(me, events, now) }, 200);
				},
			)
			.get("/sources", async (c) => {
				const me = c.get("userId");
				return c.json({ sources: await listSources(me) }, 200);
			})
			.post(
				"/sources",
				zValidator("json", addCalendarSourceSchema, (result, c) => {
					if (!result.success)
						return c.json(
							bad(
								"bad_request",
								"Paste the calendar's link (it usually ends in .ics).",
							),
							400,
						);
				}),
				async (c) => {
					const me = c.get("userId");
					const { url, label } = c.req.valid("json");
					const now = deps.now();
					const links = await linkSources(me);
					const existing = links.find((l) => l.url && sameLink(l.url, url));
					try {
						if (existing) {
							// The same link again: refresh it instead of adding a copy.
							await syncLink(me, existing, deps.fetchCalendar, now, true);
							return c.json({ source: await sourceWire(me, existing.id) }, 201);
						}
						if (links.length >= CALENDAR_LIMITS.maxLinkSources)
							return c.json(bad("too_many_sources", MSG.tooMany), 400);
						const source = await addLink(
							me,
							deps.fetchCalendar,
							url,
							label,
							now,
						);
						return c.json({ source }, 201);
					} catch (e) {
						return c.json(fetchError(e), 400);
					}
				},
			)
			.delete("/sources/:id", async (c) => {
				const me = c.get("userId");
				const id = idSchema.safeParse(c.req.param("id")).data;
				if (!id || !(await deleteSource(me, id)))
					return c.json({ error: MSG.notFound }, 404);
				return c.json({ ok: true }, 200);
			})
			.post("/sources/:id/sync", async (c) => {
				const me = c.get("userId");
				const id = idSchema.safeParse(c.req.param("id")).data;
				const row = id ? await getSource(me, id) : undefined;
				if (!row) return c.json({ error: MSG.notFound }, 404);
				if (row.kind === "device")
					return c.json(
						bad(
							"bad_request",
							"The phone's calendar is synced from the app, not from here.",
						),
						400,
					);
				try {
					await syncLink(me, row, deps.fetchCalendar, deps.now(), true);
				} catch (e) {
					return c.json(fetchError(e), 400);
				}
				return c.json({ source: await sourceWire(me, row.id) }, 200);
			})
			// An event the user adds in Moosa (#268); on today or ahead it joins the plan.
			.post(
				"/events",
				zValidator("json", createDayEventSchema, (result, c) => {
					if (!result.success)
						return c.json(
							bad(
								"bad_request",
								"An event needs a title and a start before its end.",
							),
							400,
						);
				}),
				async (c) => {
					const me = c.get("userId");
					const out = await addDayEvent(me, c.req.valid("json"), {
						...defaultPlanDeps(),
						now: deps.now,
					});
					return c.json(out, 201);
				},
			)
			// Only events the user added in Moosa; a connected calendar's stay its own.
			.delete("/events/:id", async (c) => {
				const me = c.get("userId");
				if (!(await deleteDayEvent(me, c.req.param("id"))))
					return c.json({ error: MSG.notFound }, 404);
				return c.json({ ok: true }, 200);
			})
	);
}

export const calendar = calendarRouter();
