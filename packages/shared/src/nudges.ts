import { z } from "zod";
import { dateTimeSchema, idSchema, moneySchema } from "./common";

/**
 * Nudges before the decision (#272). The server plans the next 7 days of
 * notifications; the phone schedules them as local notifications and plans
 * again on every open. The sequence rules live in docs/NOTIFICATIONS.md.
 */

export const NUDGE_CATEGORY = "moosanudge";
export const NUDGE_ACTIONS = { show: "show", fine: "fine" } as const;

/** A place Moosa offers instead of the usual purchase. */
export const nudgePlaceSchema = z.object({
	placeId: z.string().min(1),
	name: z.string().min(1),
	/** What the price is for: "a ready baguette", "soups". */
	item: z.string().min(1),
	/** The most it costs there. */
	price: moneySchema,
	/** The usual purchase minus `price`; never below zero. */
	saves: moneySchema,
	walkMinutes: z.number().int().min(1),
	address: z.string().min(1),
	lat: z.number().nullable(),
	lng: z.number().nullable(),
});

export type NudgePlace = z.infer<typeof nudgePlaceSchema>;

export const plannedNotificationSchema = z.object({
	/** Stable across plans: the same window keeps the same id. */
	id: z.string().min(1),
	kind: z.enum(["nudge", "evening"]),
	fireAt: dateTimeSchema,
	title: z.string().min(1),
	body: z.string().min(1),
	/** In-app route opened by a tap or "Show me". */
	url: z.string().startsWith("/"),
	/** The pattern a nudge is about, for "It's fine". */
	patternId: idSchema.nullable(),
});

export type PlannedNotification = z.infer<typeof plannedNotificationSchema>;

export const nudgePlanResponseSchema = z.object({
	notifications: z.array(plannedNotificationSchema),
});

export type NudgePlanResponse = z.infer<typeof nudgePlanResponseSchema>;

/**
 * `GET /api/nudges/card?pattern=&at=`: what "Show me" opens. The two places
 * of the nudge, best first, each with why it fits and what it keeps.
 */
export const nudgeCardSchema = z.object({
	places: z
		.array(
			nudgePlaceSchema.extend({
				/** One line: why this place fits the goal. */
				why: z.string().min(1),
				/** `saves` on every occasion for a month (about 4 a month weekly). */
				monthSaves: moneySchema,
				/** Apple Maps walking directions from the usual spot. */
				routeUrl: z.url(),
			}),
		)
		.min(1)
		.max(2),
	usual: z.object({
		/** "Burger King", or the category label when there is no one shop. */
		name: z.string().min(1),
		cost: moneySchema,
		/** Where the usual purchase happens, when known; never the user's position. */
		lat: z.number().nullable(),
		lng: z.number().nullable(),
	}),
	pattern: z.object({
		id: idSchema,
		/** "Burger King on long Tuesdays" */
		title: z.string().min(1),
		/** "Around 17:25 · 5 weeks in a row" */
		detail: z.string().min(1),
		/** Oldest first, for the streak dots. */
		occasions: z.array(z.boolean()),
	}),
	goal: z
		.object({
			id: idSchema,
			words: z.string().min(1),
			/** "your Japan trip" */
			short: z.string().min(1),
		})
		.nullable(),
	/** Real places around, from OpenStreetMap; no prices. */
	alsoNearby: z.array(
		z.object({
			name: z.string().min(1),
			kind: z.string().min(1),
			walkMinutes: z.number().int().min(1),
			fit: z.string().min(1),
		}),
	),
	/** Shown under `alsoNearby` when it is not empty. */
	attribution: z.string().nullable(),
	/** The choice already made from this nudge, if any. */
	choice: z
		.object({
			choice: z.enum(["going", "fine"]),
			placeId: z.string().nullable(),
		})
		.nullable(),
	/** The window the nudge was for. */
	at: dateTimeSchema,
});

export type NudgeCard = z.infer<typeof nudgeCardSchema>;

export const nudgeChoiceInputSchema = z.object({
	patternId: idSchema,
	placeId: z.string().min(1).nullable(),
	choice: z.enum(["going", "fine"]),
	/** The window the nudge was for (the demo's Tuesday); defaults to now. */
	at: dateTimeSchema.optional(),
});

export type NudgeChoiceInput = z.infer<typeof nudgeChoiceInputSchema>;

/**
 * `GET /api/nudges/echo`: today's choice, said once on Today and the goal.
 * "going" until a matching purchase arrives, then "picked" with what it kept.
 */
export const nudgeEchoSchema = z.object({
	echo: z
		.object({
			status: z.enum(["going", "picked"]),
			line: z.string().min(1),
			placeName: z.string().min(1),
			goalId: idSchema.nullable(),
			kept: moneySchema.nullable(),
			/** What the chosen place costs (its most), for the demo's payment. */
			price: moneySchema.nullable(),
		})
		.nullable(),
});

export type NudgeEcho = z.infer<typeof nudgeEchoSchema>;

/** `POST /api/demo/nudge-now`: the next Tuesday's nudge, to fire in seconds. */
export const demoNudgeNowSchema = z.object({
	inSeconds: z.number().int().min(1).max(60).default(10),
});
