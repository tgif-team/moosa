import {
	boolean,
	index,
	pgTable,
	primaryKey,
	real,
	text,
	timestamp,
	uuid,
} from "drizzle-orm/pg-core";
import { user } from "../auth-schema";
import { goals } from "./goals";
import { transactions } from "./transactions";

/**
 * Stored AI decisions for the score (issue #65), so a score never changes
 * between two loads because the model answered differently. Only the
 * decision is kept, never what the model was shown.
 *
 * `goal_match_decisions`: whether a purchase counts toward a goal, and on
 * which side of a swap. Keyed by the goal's words (`words_hash`), so editing
 * the goal's words decides again.
 */
export const goalMatchDecisions = pgTable(
	"goal_match_decisions",
	{
		transactionId: uuid("transaction_id")
			.notNull()
			.references(() => transactions.id, { onDelete: "cascade" }),
		goalId: uuid("goal_id")
			.notNull()
			.references(() => goals.id, { onDelete: "cascade" }),
		wordsHash: text("words_hash").notNull(),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		counts: boolean("counts").notNull(),
		// "avoid" or "prefer" for a swap goal that counts; null otherwise.
		side: text("side").$type<"avoid" | "prefer">(),
		decidedAt: timestamp("decided_at", { withTimezone: true })
			.defaultNow()
			.notNull(),
	},
	(t) => [
		primaryKey({ columns: [t.transactionId, t.goalId, t.wordsHash] }),
		index("goal_match_decisions_user_idx").on(t.userId),
	],
);

/**
 * `calendar_event_kinds`: the exception kind the AI gave an event's title
 * ("birthday", "trip", ... or "none"), keyed by the event and a hash of its
 * title. The title itself is not stored here. No foreign key on the event:
 * a calendar sync keeps the ids of events that did not change (#276), but a
 * moved, renamed or removed event's row goes, so a decision is reused by the
 * same title's hash and rows for events that no longer exist are deleted on
 * the next review load.
 */
export const calendarEventKinds = pgTable(
	"calendar_event_kinds",
	{
		eventId: uuid("event_id").notNull(),
		titleHash: text("title_hash").notNull(),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		kind: text("kind").notNull(),
		decidedAt: timestamp("decided_at", { withTimezone: true })
			.defaultNow()
			.notNull(),
	},
	(t) => [
		primaryKey({ columns: [t.eventId, t.titleHash] }),
		index("calendar_event_kinds_user_idx").on(t.userId, t.titleHash),
	],
);

/**
 * `hard_day_decisions` (#145, docs/SCORE.md "Hard-day purchases"): the
 * probability that a purchase was about getting through a demanding day,
 * decided once per purchase by the decision model (`source: "model"`) or
 * the rule estimate (`"fallback"`), with the day's heaviness and
 * confidence it was decided on. First decision wins. What the model was
 * shown is not stored.
 */
export const hardDayDecisions = pgTable(
	"hard_day_decisions",
	{
		transactionId: uuid("transaction_id")
			.primaryKey()
			.references(() => transactions.id, { onDelete: "cascade" }),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		p: real("p").notNull(),
		heaviness: real("heaviness").notNull(),
		confidence: real("confidence").notNull(),
		source: text("source", { enum: ["model", "fallback"] }).notNull(),
		decidedAt: timestamp("decided_at", { withTimezone: true })
			.defaultNow()
			.notNull(),
	},
	(t) => [index("hard_day_decisions_user_idx").on(t.userId)],
);
