import {
	jsonb,
	pgTable,
	primaryKey,
	text,
	timestamp,
} from "drizzle-orm/pg-core";
import { user } from "../auth-schema";

export const moneyQuestions = pgTable(
	"money_questions",
	{
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		id: text("id").notNull(),
		text: text("text").notNull(),
		offer: jsonb("offer"),
		status: text("status", { enum: ["open", "accepted", "fine", "later"] })
			.notNull()
			.default("open"),
		snoozedUntil: timestamp("snoozed_until", { withTimezone: true }),
		createdAt: timestamp("created_at", { withTimezone: true })
			.defaultNow()
			.notNull(),
	},
	(t) => [primaryKey({ columns: [t.userId, t.id] })],
);
