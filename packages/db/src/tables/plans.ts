import {
	boolean,
	date,
	index,
	integer,
	jsonb,
	numeric,
	pgTable,
	text,
	timestamp,
	uniqueIndex,
	uuid,
} from "drizzle-orm/pg-core";
import { user } from "../auth-schema";
import { calendarEvents } from "./activity";

/**
 * Day plans (#268): what the user means to do with a day and what Moosa
 * expects it to cost. A plan covers `from` to `to`; a single day has both
 * the same, so a trip of several days (#269) fits the same row later.
 * Events the user adds live in `calendar_events` (source "you") like any
 * calendar's, so the score, patterns and Ask Moosa read them unchanged.
 */
export const dayPlans = pgTable(
	"day_plans",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		from: date("from", { mode: "string" }).notNull(),
		to: date("to", { mode: "string" }).notNull(),
		/** The suggestion shown and its answer, so it is asked once. */
		suggestion: jsonb("suggestion").$type<{
			id: string;
			answer: "accepted" | "skipped";
		} | null>(),
		/** Lines kept from accepted suggestions ("Pack lunch"). */
		intentions: jsonb("intentions").$type<string[]>().notNull().default([]),
		/** The rest of the day (spending outside the items) when the plan was set, whole units. */
		rest: numeric("rest", { precision: 14, scale: 2 }),
		currency: text("currency").notNull().default("HUF"),
		createdAt: timestamp("created_at", { withTimezone: true })
			.defaultNow()
			.notNull(),
		updatedAt: timestamp("updated_at", { withTimezone: true })
			.defaultNow()
			.notNull(),
	},
	(t) => [uniqueIndex("day_plans_user_range_idx").on(t.userId, t.from, t.to)],
);

/** One item on a plan: an event (the calendar's or the user's) or a spend with no time. */
export const planItems = pgTable(
	"plan_items",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		planId: uuid("plan_id")
			.notNull()
			.references(() => dayPlans.id, { onDelete: "cascade" }),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		/** The event behind it; null for a spend with no time, or once the event is gone. */
		eventId: uuid("event_id").references(() => calendarEvents.id, {
			onDelete: "set null",
		}),
		title: text("title").notNull(),
		startMin: integer("start_min"),
		endMin: integer("end_min"),
		/** Moosa's estimate when the plan was set (see `costEstimateSchema`). */
		estimate: jsonb("estimate").notNull(),
		/** The user's own figure; null means Moosa's usual counts. */
		expected: numeric("expected", { precision: 14, scale: 2 }),
		/** False when removed from the plan (kept so a calendar event is not added back). */
		active: boolean("active").notNull().default(true),
		createdAt: timestamp("created_at", { withTimezone: true })
			.defaultNow()
			.notNull(),
	},
	(t) => [
		index("plan_items_plan_idx").on(t.planId),
		index("plan_items_user_idx").on(t.userId),
	],
);

/** A sentence the user told Moosa about a day (#268), in their own words. */
export const dayTold = pgTable(
	"day_told",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		date: date("date", { mode: "string" }).notNull(),
		words: text("words").notNull(),
		createdAt: timestamp("created_at", { withTimezone: true })
			.defaultNow()
			.notNull(),
	},
	(t) => [index("day_told_user_idx").on(t.userId, t.date)],
);

/**
 * What the model wrote about the user's days (#268): a past day's
 * conclusion ("conclusion:YYYY-MM-DD"), the insight cards ("insights") and
 * cost lines. Keyed by a hash of the facts it was given, so it is written
 * once per set of facts and never changes between two loads.
 */
export const dayWritings = pgTable(
	"day_writings",
	{
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		key: text("key").notNull(),
		factsHash: text("facts_hash").notNull(),
		payload: jsonb("payload").notNull(),
		writtenAt: timestamp("written_at", { withTimezone: true })
			.defaultNow()
			.notNull(),
	},
	(t) => [uniqueIndex("day_writings_user_key_idx").on(t.userId, t.key)],
);
