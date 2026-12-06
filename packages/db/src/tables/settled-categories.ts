import { pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { user } from "../auth-schema";
import { transactions } from "./transactions";

/**
 * The category a purchase had when its day settled, written the first time a
 * later answer ("Who's this?") is about to change it. Review reads it back
 * so a settled day is always scored with the category it settled with.
 * `category` is null when the purchase had none then.
 */
export const settledCategories = pgTable("settled_categories", {
	transactionId: uuid("transaction_id")
		.primaryKey()
		.references(() => transactions.id, { onDelete: "cascade" }),
	userId: text("user_id")
		.notNull()
		.references(() => user.id, { onDelete: "cascade" }),
	category: text("category"),
	frozenAt: timestamp("frozen_at", { withTimezone: true })
		.defaultNow()
		.notNull(),
});
