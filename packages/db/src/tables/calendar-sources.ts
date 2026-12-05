import { sql } from "drizzle-orm";
import {
	index,
	integer,
	pgTable,
	text,
	timestamp,
	uniqueIndex,
	uuid,
} from "drizzle-orm/pg-core";
import { user } from "../auth-schema";
import { calendarEvents } from "./activity";

/**
 * Connected calendars (#40): the phone's calendar ("device", one per user)
 * or a calendar link ("link", an .ics address the server fetches). Their
 * events live in `calendar_events` like seeded ones; `calendar_source_events`
 * records which rows belong to which source, so a sync or a disconnect
 * touches only that source's rows. The raw .ics text is never stored.
 */
export const calendarSources = pgTable(
	"calendar_sources",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		kind: text("kind", { enum: ["device", "link"] }).notNull(),
		label: text("label").notNull(),
		/** Link sources only. A private calendar address: never logged or returned. */
		url: text("url"),
		etag: text("etag"),
		lastModified: text("last_modified"),
		/** Rows written by the last sync; fewer now means something else removed them (demo reset). */
		syncedEvents: integer("synced_events").notNull().default(0),
		lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }).notNull(),
		/** Last background refresh attempt, so a failing link is not retried on every review. */
		lastAttemptAt: timestamp("last_attempt_at", { withTimezone: true }),
		createdAt: timestamp("created_at", { withTimezone: true })
			.defaultNow()
			.notNull(),
	},
	(t) => [
		index("calendar_sources_user_idx").on(t.userId),
		uniqueIndex("calendar_sources_one_device_idx")
			.on(t.userId)
			.where(sql`${t.kind} = 'device'`),
	],
);

export const calendarSourceEvents = pgTable(
	"calendar_source_events",
	{
		eventId: uuid("event_id")
			.primaryKey()
			.references(() => calendarEvents.id, { onDelete: "cascade" }),
		sourceId: uuid("source_id")
			.notNull()
			.references(() => calendarSources.id, { onDelete: "cascade" }),
	},
	(t) => [index("calendar_source_events_source_idx").on(t.sourceId)],
);
