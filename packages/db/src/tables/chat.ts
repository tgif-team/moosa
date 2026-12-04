import { pgTable, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";
import { user } from "../auth-schema";

export const dms = pgTable(
	"dms",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		userA: text("user_a")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		userB: text("user_b")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		createdAt: timestamp("created_at").defaultNow().notNull(),
	},
	(t) => [unique().on(t.userA, t.userB)],
);
