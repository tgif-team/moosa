import {
	date,
	jsonb,
	pgTable,
	primaryKey,
	text,
	timestamp,
} from "drizzle-orm/pg-core";
import { user } from "../auth-schema";

/**
 * The morning check-in (#66): how a day felt, one row per user and
 * Budapest day. Personal data kept on the server (docs/CONSENT.md). The
 * score never reads this table; the insight reads `feel` and `tags`, never
 * `note`.
 */
export const checkins = pgTable(
	"checkins",
	{
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		date: date("date").notNull(),
		feel: text("feel", {
			enum: ["rough", "low", "okay", "good", "great"],
		}).notNull(),
		tags: jsonb("tags").$type<string[]>().notNull().default([]),
		note: text("note"),
		createdAt: timestamp("created_at", { withTimezone: true })
			.defaultNow()
			.notNull(),
		updatedAt: timestamp("updated_at", { withTimezone: true })
			.defaultNow()
			.notNull(),
	},
	(t) => [primaryKey({ columns: [t.userId, t.date] })],
);
