import {
	date,
	jsonb,
	pgTable,
	primaryKey,
	text,
	timestamp,
} from "drizzle-orm/pg-core";
import { user } from "../auth-schema";

// Computed daily reviews (issue #10), one per user and local day. The
// fingerprint is a hash of everything the review was computed from, so a
// changed transaction, reflection or goal is noticed on the next read.
export const reviewCache = pgTable(
	"review_cache",
	{
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		date: date("date").notNull(),
		fingerprint: text("fingerprint").notNull(),
		// The DailyReview from @moosa/shared, as returned by the API.
		review: jsonb("review").$type<Record<string, unknown>>().notNull(),
		insightSource: text("insight_source").$type<"rules" | "llm">().notNull(),
		computedAt: timestamp("computed_at", { withTimezone: true })
			.defaultNow()
			.notNull(),
	},
	(t) => [primaryKey({ columns: [t.userId, t.date] })],
);
