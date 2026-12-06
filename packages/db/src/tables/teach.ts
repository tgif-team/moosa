import {
	index,
	jsonb,
	pgTable,
	primaryKey,
	text,
	timestamp,
} from "drizzle-orm/pg-core";
import { user } from "../auth-schema";

/**
 * Moosa's guess for a "What was this?" / "Who's this?" card (#235), decided
 * once by the decision model and kept, so the pre-selected answer never
 * changes between two loads. Keyed by what was shown to the model
 * (`state_hash`: the shop name or the payment's shape, and the goals'
 * words), so editing a goal decides again. Only the decision is kept.
 */
export const teachGuesses = pgTable(
	"teach_guesses",
	{
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		key: text("key").notNull(),
		direction: text("direction", { enum: ["in", "out"] }).notNull(),
		stateHash: text("state_hash").notNull(),
		/** Option id → probability, from the model. */
		probabilities: jsonb("probabilities")
			.$type<Record<string, number>>()
			.notNull(),
		decidedAt: timestamp("decided_at", { withTimezone: true })
			.defaultNow()
			.notNull(),
	},
	(t) => [
		primaryKey({ columns: [t.userId, t.key, t.direction, t.stateHash] }),
		index("teach_guesses_user_idx").on(t.userId),
	],
);
