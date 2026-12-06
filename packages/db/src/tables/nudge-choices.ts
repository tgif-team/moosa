import { numeric, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { user } from "../auth-schema";

/**
 * What the user chose from a nudge (#272): "going" to a place Moosa offered,
 * or "fine" (the pattern is fine and never nudges again). A "going" turns
 * into a pick once a purchase at that place arrives, read at load time.
 */
export const nudgeChoices = pgTable("nudge_choices", {
	id: uuid("id").defaultRandom().primaryKey(),
	userId: text("user_id")
		.notNull()
		.references(() => user.id, { onDelete: "cascade" }),
	patternId: uuid("pattern_id").notNull(),
	/** null for "fine". */
	placeId: text("place_id"),
	placeName: text("place_name"),
	choice: text("choice").notNull(),
	/** The usual purchase the place was compared with. */
	usualAmount: numeric("usual_amount", { precision: 14, scale: 2 }),
	currency: text("currency"),
	goalId: uuid("goal_id"),
	/** The window the nudge was for. */
	at: timestamp("at", { withTimezone: true }).notNull(),
	createdAt: timestamp("created_at", { withTimezone: true })
		.defaultNow()
		.notNull(),
});
