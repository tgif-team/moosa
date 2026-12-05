import { integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { user } from "../auth-schema";

/**
 * "Delete my data" asked for (#120). The account is deleted once `deleteAt`
 * has passed; signing in before then can undo it. Goes with the user row.
 */
export const accountDeletions = pgTable("account_deletions", {
	userId: text("user_id")
		.primaryKey()
		.references(() => user.id, { onDelete: "cascade" }),
	requestedAt: timestamp("requested_at", { withTimezone: true }).notNull(),
	deleteAt: timestamp("delete_at", { withTimezone: true }).notNull(),
	/** Bank connections ended at the request; they stay ended after an undo. */
	banksEnded: integer("banks_ended").notNull().default(0),
});
