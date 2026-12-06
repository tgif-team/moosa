import {
	index,
	numeric,
	pgTable,
	text,
	timestamp,
	uniqueIndex,
	uuid,
} from "drizzle-orm/pg-core";
import { user } from "../auth-schema";
import { bankAccounts } from "./bank";

/**
 * A balance that was true at one moment (#270). The live balance is the
 * latest anchor plus money in and minus money out since `at`.
 * - "you": the user typed it. Each entry is kept, so Moosa can see how far
 *   its own count had drifted when the user corrects it.
 * - "bank": read from a connected account; one row per account, replaced on
 *   each read, removed with the account.
 */
export const balanceAnchors = pgTable(
	"balance_anchors",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		source: text("source", { enum: ["you", "bank"] }).notNull(),
		accountId: uuid("account_id").references(() => bankAccounts.id, {
			onDelete: "cascade",
		}),
		amount: numeric("amount", { precision: 14, scale: 2 }).notNull(),
		currency: text("currency").notNull(),
		/** When the amount was true. */
		at: timestamp("at", { withTimezone: true }).notNull(),
		/** What Moosa's own count said just before the user typed this one. */
		counted: numeric("counted", { precision: 14, scale: 2 }),
		createdAt: timestamp("created_at", { withTimezone: true })
			.defaultNow()
			.notNull(),
	},
	(t) => [
		index("balance_anchors_user_idx").on(t.userId, t.at),
		uniqueIndex("balance_anchors_account_idx").on(t.accountId),
	],
);
