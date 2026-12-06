import {
	boolean,
	pgTable,
	text,
	timestamp,
	unique,
	uuid,
} from "drizzle-orm/pg-core";
import { user } from "../auth-schema";

// One row per push sent: stops duplicates and counts the daily limit.
export const notificationLog = pgTable(
	"notification_log",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		type: text("type").notNull(),
		/** What the push is about, e.g. a transaction id. */
		key: text("key").notNull(),
		sentAt: timestamp("sent_at", { withTimezone: true }).defaultNow().notNull(),
	},
	(t) => [unique("notification_log_once").on(t.userId, t.type, t.key)],
);

// The user's switches. No row means everything on.
export const notificationPrefs = pgTable("notification_prefs", {
	userId: text("user_id")
		.primaryKey()
		.references(() => user.id, { onDelete: "cascade" }),
	purchases: boolean("purchases").default(true).notNull(),
	headsUps: boolean("heads_ups").default(true).notNull(),
	gym: boolean("gym").default(true).notNull(),
});
