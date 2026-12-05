import { index, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { user } from "../auth-schema";

export const calendarEvents = pgTable(
	"calendar_events",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		kind: text("kind", { enum: ["class", "deadline", "all_day"] }).notNull(),
		title: text("title").notNull(),
		startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
		endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
		source: text("source").notNull(),
	},
	(t) => [index("calendar_events_user_idx").on(t.userId, t.startsAt)],
);

export const workouts = pgTable(
	"workouts",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
		endedAt: timestamp("ended_at", { withTimezone: true }).notNull(),
		source: text("source").notNull(),
	},
	(t) => [index("workouts_user_idx").on(t.userId, t.startedAt)],
);
