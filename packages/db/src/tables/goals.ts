import { jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { user } from "../auth-schema";

export const goals = pgTable("goals", {
	id: uuid("id").defaultRandom().primaryKey(),
	userId: text("user_id")
		.notNull()
		.references(() => user.id, { onDelete: "cascade" }),
	type: text("type", { enum: ["limit", "swap", "save_toward"] }).notNull(),
	originalWords: text("original_words").notNull(),
	// The type-specific fields of the shared goal schema (subject, cap, ...).
	details: jsonb("details").$type<Record<string, unknown>>().notNull(),
	createdAt: timestamp("created_at", { withTimezone: true })
		.defaultNow()
		.notNull(),
});
