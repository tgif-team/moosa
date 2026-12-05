import {
	integer,
	pgTable,
	text,
	timestamp,
	uniqueIndex,
	uuid,
} from "drizzle-orm/pg-core";
import { user } from "../auth-schema";

/**
 * Habits the AI noticed in the imported history (#46). Confirmed ones
 * (answer "yes") go into the review and Pause context; rejected ones are
 * kept only so they are never suggested or used again.
 */
export const noticedHabits = pgTable(
	"noticed_habits",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		/** The fact behind it, e.g. "weekday:sun:delivery". */
		factKey: text("fact_key").notNull(),
		kind: text("kind").notNull(),
		text: text("text").notNull(),
		evidence: text("evidence").notNull(),
		/** "yes", "no" or null while unanswered. */
		answer: text("answer"),
		position: integer("position").notNull().default(0),
		createdAt: timestamp("created_at", { withTimezone: true })
			.defaultNow()
			.notNull(),
	},
	(t) => [uniqueIndex("noticed_habits_fact_idx").on(t.userId, t.factKey)],
);
