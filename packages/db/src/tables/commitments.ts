import {
	date,
	index,
	jsonb,
	pgTable,
	text,
	timestamp,
	uniqueIndex,
	uuid,
} from "drizzle-orm/pg-core";
import { user } from "../auth-schema";

/**
 * Moosa's step, answered (#266). "I'll try it" makes a commitment Moosa
 * remembers and checks the next day; "Not for me" keeps the reason, so
 * Moosa stops offering that kind of step. One row per user and step day.
 * Personal data kept on the server (docs/CONSENT.md).
 */
export const insightCommitments = pgTable(
	"insight_commitments",
	{
		id: uuid("id").primaryKey().defaultRandom(),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		/** The reviewed day the step came from (Budapest). */
		sourceDate: date("source_date").notNull(),
		/** The day the step is for: the day after `sourceDate`. */
		forDate: date("for_date").notNull(),
		/** The step as the user saw it. */
		text: text("text").notNull(),
		/** The engine's step behind it (InsightStep, without its text). */
		step: jsonb("step").$type<Record<string, unknown>>().notNull(),
		answer: text("answer", { enum: ["try", "not_for_me"] }).notNull(),
		/** "Not for me": why, in one tap. */
		reason: text("reason", {
			enum: ["already_do", "not_realistic", "not_my_days", "other"],
		}),
		/** Worked out after `forDate`: from the data, or from the user's own word. */
		outcome: text("outcome", { enum: ["kept", "missed", "unclear"] }),
		/** The user's "Did you?" answer when the data couldn't tell. */
		said: text("said", { enum: ["yes", "not_this_time"] }),
		/** The follow-up line was seen and put away. */
		closedAt: timestamp("closed_at", { withTimezone: true }),
		/** The evening reminder went out. */
		remindedAt: timestamp("reminded_at", { withTimezone: true }),
		createdAt: timestamp("created_at", { withTimezone: true })
			.defaultNow()
			.notNull(),
	},
	(t) => [
		uniqueIndex("insight_commitments_user_source").on(t.userId, t.sourceDate),
		index("insight_commitments_for").on(t.forDate),
	],
);
