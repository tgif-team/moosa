import {
	date,
	integer,
	jsonb,
	pgTable,
	primaryKey,
	text,
} from "drizzle-orm/pg-core";
import { user } from "../auth-schema";

export const dailyScores = pgTable(
	"daily_scores",
	{
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		date: date("date").notNull(),
		score: integer("score").notNull(),
		contributors: jsonb("contributors")
			.$type<
				{ points: number; label: string; transactionId: string | null }[]
			>()
			.notNull(),
		insight: text("insight").notNull(),
	},
	(t) => [primaryKey({ columns: [t.userId, t.date] })],
);
