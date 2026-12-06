import { zValidator } from "@hono/zod-validator";
import {
	createTripSchema,
	setTripLineSchema,
	tripAsideSchema,
	tripLineKeySchema,
	tripMatchSchema,
} from "@moosa/shared";
import { type Context, Hono, type MiddlewareHandler } from "hono";
import { z } from "zod";
import { auth } from "../auth";
import {
	answerMatch,
	createTrip,
	listTrips,
	putAside,
	readTrip,
	removeTrip,
	setLine,
	startBucket,
	TripError,
} from "../lib/trips/service";

type Env = { Variables: { userId: string } };
type UserIdOf = (headers: Headers) => Promise<string | undefined>;

const sessionUser: UserIdOf = async (headers) =>
	(await auth.api.getSession({ headers }))?.user.id;

/** The trip functions the routes call (and Ask Moosa's tools may, #298). */
export type TripsApi = {
	list: typeof listTrips;
	create: typeof createTrip;
	read: typeof readTrip;
	setLine: typeof setLine;
	startBucket: typeof startBucket;
	putAside: typeof putAside;
	answer: typeof answerMatch;
	remove: typeof removeTrip;
};

const tripsApi: TripsApi = {
	list: (u) => listTrips(u),
	create: (u, x) => createTrip(u, x),
	read: (u, i) => readTrip(u, i),
	setLine: (u, i, k, a) => setLine(u, i, k, a),
	startBucket: (u, i) => startBucket(u, i),
	putAside: (u, i, a) => putAside(u, i, a),
	answer: (u, i, t, a) => answerMatch(u, i, t, a),
	remove: (u, i) => removeTrip(u, i),
};

const idParam = z.object({ id: z.guid() });
const lineParam = idParam.extend({ key: tripLineKeySchema });
const badIf = (r: { success: boolean }, c: Context) =>
	r.success
		? undefined
		: c.json({ error: "Something about that request wasn't right." }, 400);

/** Trips and buckets (#269). */
export function tripsRoute(
	api: TripsApi = tripsApi,
	userIdOf: UserIdOf = sessionUser,
) {
	const requireUser: MiddlewareHandler<Env> = async (c, next) => {
		const userId = await userIdOf(c.req.raw.headers);
		if (!userId) return c.json({ error: "Unauthorized" }, 401);
		c.set("userId", userId);
		await next();
	};
	return new Hono<Env>()
		.use("*", requireUser)
		.onError((err, c) => {
			if (err instanceof TripError)
				return c.json({ error: err.message }, err.status);
			// Never the error itself: it can quote a trip's title.
			console.error(`trips request failed: ${err.name}`);
			return c.json({ error: "Moosa couldn't load your trips." }, 500);
		})
		.get("/", async (c) => c.json({ trips: await api.list(c.get("userId")) }))
		.post("/", zValidator("json", createTripSchema, badIf), async (c) =>
			c.json(await api.create(c.get("userId"), c.req.valid("json"))),
		)
		.get("/:id", zValidator("param", idParam, badIf), async (c) =>
			c.json(await api.read(c.get("userId"), c.req.valid("param").id)),
		)
		.delete("/:id", zValidator("param", idParam, badIf), async (c) => {
			await api.remove(c.get("userId"), c.req.valid("param").id);
			return c.json({ ok: true as const });
		})
		.patch(
			"/:id/lines/:key",
			zValidator("param", lineParam, badIf),
			zValidator("json", setTripLineSchema, badIf),
			async (c) => {
				const { id, key } = c.req.valid("param");
				return c.json(
					await api.setLine(
						c.get("userId"),
						id,
						key,
						c.req.valid("json").amount,
					),
				);
			},
		)
		.post("/:id/bucket", zValidator("param", idParam, badIf), async (c) =>
			c.json(await api.startBucket(c.get("userId"), c.req.valid("param").id)),
		)
		.post(
			"/:id/aside",
			zValidator("param", idParam, badIf),
			zValidator("json", tripAsideSchema, badIf),
			async (c) =>
				c.json(
					await api.putAside(
						c.get("userId"),
						c.req.valid("param").id,
						c.req.valid("json").amount,
					),
				),
		)
		.post(
			"/:id/match",
			zValidator("param", idParam, badIf),
			zValidator("json", tripMatchSchema, badIf),
			async (c) => {
				const { transactionId, answer } = c.req.valid("json");
				return c.json(
					await api.answer(
						c.get("userId"),
						c.req.valid("param").id,
						transactionId,
						answer,
					),
				);
			},
		);
}

export const trips = tripsRoute();
