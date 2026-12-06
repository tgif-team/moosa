import {
	boolean,
	pgTable,
	primaryKey,
	real,
	text,
	timestamp,
	uuid,
} from "drizzle-orm/pg-core";
import { user } from "../auth-schema";
import { goals } from "./goals";

export const merchantAnswers = pgTable("merchant_answers", {
	key: text("key").primaryKey(),
	category: text("category"),
	confidence: real("confidence").notNull(),
	name: text("name"),
	kind: text("kind"),
	person: boolean("person").notNull().default(false),
	decidedAt: timestamp("decided_at", { withTimezone: true })
		.notNull()
		.defaultNow(),
});

export const savingDestinations = pgTable(
	"saving_destinations",
	{
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		key: text("key").notNull(),
		goalId: uuid("goal_id").references(() => goals.id, { onDelete: "cascade" }),
		updatedAt: timestamp("updated_at", { withTimezone: true })
			.notNull()
			.defaultNow(),
	},
	(t) => [primaryKey({ columns: [t.userId, t.key] })],
);
