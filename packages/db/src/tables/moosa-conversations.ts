import {
	index,
	integer,
	jsonb,
	pgTable,
	primaryKey,
	text,
	timestamp,
	uuid,
} from "drizzle-orm/pg-core";
import { user } from "../auth-schema";

/**
 * Moosa conversations (#263). Each one is its own chat room in dotwire, and
 * the room id is this row's id, so the model only ever reads that room. The
 * messages live in dotwire; this row is the list entry (title, preview, last
 * activity). Kept while it is one of the user's 10 newest or used in the
 * last 14 days (`apps/api/src/lib/conversations/retention.ts`).
 */
export const moosaConversations = pgTable(
	"moosa_conversations",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		/** Model-written (or the first question, trimmed, with AI off). */
		title: text("title"),
		/** True once the title was rewritten after a clear topic shift. */
		retitled: integer("retitled").default(0).notNull(),
		/** The start of Moosa's latest answer, for the list row. */
		preview: text("preview"),
		/** The screen chip of the latest question ("purchase", "money"...). */
		screen: text("screen"),
		/** That chip's label ("Lidl · 3 450 Ft"), to resume on the same thing. */
		label: text("label"),
		/** How many questions the user asked here. */
		questions: integer("questions").default(0).notNull(),
		createdAt: timestamp("created_at", { withTimezone: true })
			.defaultNow()
			.notNull(),
		/** The latest message either way; null until the first question. */
		lastAt: timestamp("last_at", { withTimezone: true }),
	},
	(t) => [index("moosa_conversations_user_last_idx").on(t.userId, t.lastAt)],
);

/** The suggested questions a user saw last, per screen, so the next set differs. */
export const moosaSuggestionSets = pgTable(
	"moosa_suggestion_sets",
	{
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		screen: text("screen").notNull(),
		keys: jsonb("keys").$type<string[]>().notNull(),
		questions: jsonb("questions").$type<string[]>().notNull(),
		shownAt: timestamp("shown_at", { withTimezone: true })
			.defaultNow()
			.notNull(),
	},
	(t) => [primaryKey({ columns: [t.userId, t.screen] })],
);
