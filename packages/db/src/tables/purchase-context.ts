import {
	boolean,
	index,
	pgTable,
	text,
	timestamp,
	uuid,
} from "drizzle-orm/pg-core";
import { user } from "../auth-schema";
import { transactions } from "./transactions";

/**
 * Purchase context (#65): the user's answer to "what was going on?" for one
 * purchase. One row per transaction, editable. `kind` is null when only a
 * note was kept (AI off, no key, or the AI could not tell). The note stays
 * here: it never reaches the score or the insight.
 *
 * `source: "chat"` is reserved for "Ask Moosa" (#70), which writes through
 * the same logic (apps/api/src/lib/purchase-context/service.ts). The
 * check-in mood (#66) is a future input to `rough_day`.
 */
export const purchaseContext = pgTable(
	"purchase_context",
	{
		transactionId: uuid("transaction_id")
			.primaryKey()
			.references(() => transactions.id, { onDelete: "cascade" }),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		kind: text("kind", {
			enum: ["planned", "needed", "rough_day", "treat", "impulse"],
		}),
		/**
		 * True once the answer was saved after its day settled. A late answer
		 * teaches (patterns, Money, Ask Moosa) but never moves the day's score:
		 * scoring reads `scoredKind` instead of `kind` for late rows.
		 */
		late: boolean("late").notNull().default(false),
		/** The kind that counted when the day settled (null: none did). */
		scoredKind: text("scored_kind", {
			enum: ["planned", "needed", "rough_day", "treat", "impulse"],
		}),
		note: text("note"),
		source: text("source", {
			enum: ["card", "transaction", "chat", "later"],
		}).notNull(),
		decidedBy: text("decided_by", { enum: ["user", "ai"] }).notNull(),
		createdAt: timestamp("created_at", { withTimezone: true })
			.defaultNow()
			.notNull(),
		updatedAt: timestamp("updated_at", { withTimezone: true })
			.defaultNow()
			.notNull(),
	},
	(t) => [index("purchase_context_user_idx").on(t.userId)],
);
