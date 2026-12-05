import {
	date,
	pgTable,
	primaryKey,
	text,
	timestamp,
} from "drizzle-orm/pg-core";
import { user } from "../auth-schema";

/**
 * The weekly gym question (#145): one row per user and week (the Monday it
 * starts on). `askedAt` is set when the Sunday push is claimed, so a week is
 * asked at most once. `answer` is the user's: few, once or none ("A few
 * times", "Once", "Not this week"). `costLineAt` marks the one time Moosa
 * named the membership's cost, after three "Not this week" answers in a row.
 */
export const gymCheckins = pgTable(
	"gym_checkins",
	{
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		weekStart: date("week_start").notNull(),
		askedAt: timestamp("asked_at", { withTimezone: true }),
		answer: text("answer", { enum: ["few", "once", "none"] }),
		answeredAt: timestamp("answered_at", { withTimezone: true }),
		costLineAt: timestamp("cost_line_at", { withTimezone: true }),
	},
	(t) => [primaryKey({ columns: [t.userId, t.weekStart] })],
);
