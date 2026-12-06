import {
	boolean,
	index,
	numeric,
	pgTable,
	primaryKey,
	text,
	timestamp,
	uniqueIndex,
	uuid,
} from "drizzle-orm/pg-core";
import { user } from "../auth-schema";
import { bankAccounts } from "./bank";
import { goals } from "./goals";
import { importRuns } from "./profile";

/**
 * Money in from a connected bank (#199): salary, allowance, a friend paying
 * back. Context only, it never moves the score. The payer's name is shown to
 * the user and never sent to an AI. Removed with the bank connection or the
 * statement import it came from.
 */
export const moneyIn = pgTable(
	"money_in",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		/** The bank account it came from; null for a statement import. */
		accountId: uuid("account_id").references(() => bankAccounts.id, {
			onDelete: "cascade",
		}),
		/** The statement import it came from; null for a bank connection. */
		importRunId: uuid("import_run_id").references(() => importRuns.id, {
			onDelete: "cascade",
		}),
		refHash: text("ref_hash").notNull(),
		amount: numeric("amount", { precision: 14, scale: 2 }).notNull(),
		currency: text("currency").notNull(),
		payerName: text("payer_name"),
		/** `merchantKey` of the payer, to match a label. */
		payerKey: text("payer_key").notNull(),
		category: text("category"),
		occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull(),
		/** The account's balance right after it, when the bank gives it (#307). */
		balanceAfter: numeric("balance_after", { precision: 14, scale: 2 }),
	},
	(t) => [
		uniqueIndex("money_in_user_ref_idx").on(t.userId, t.refHash),
		index("money_in_user_time_idx").on(t.userId, t.occurredAt),
	],
);

/**
 * What the user told Moosa about someone they pay or get paid by (#199).
 * One answer applies to every past and future bank entry with that key in
 * that direction. `note` is the user's own words; the name is not stored here.
 */
export const counterpartyLabels = pgTable(
	"counterparty_labels",
	{
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		key: text("key").notNull(),
		direction: text("direction", { enum: ["in", "out"] }).notNull(),
		/** Null while only snoozed ("Not now"). */
		category: text("category"),
		note: text("note"),
		/** #235: "this served my goal": the shop's purchases count as planned. */
		goalId: uuid("goal_id").references(() => goals.id, {
			onDelete: "set null",
		}),
		shop: boolean("shop").notNull().default(false),
		snoozedUntil: timestamp("snoozed_until", { withTimezone: true }),
		updatedAt: timestamp("updated_at", { withTimezone: true })
			.defaultNow()
			.notNull(),
	},
	(t) => [primaryKey({ columns: [t.userId, t.key, t.direction] })],
);

/**
 * The user's own monthly budget (#199). Without a row, Moosa uses regular
 * income minus rent and bills. Context only: the score doesn't read it.
 */
export const budgets = pgTable("budgets", {
	userId: text("user_id")
		.primaryKey()
		.references(() => user.id, { onDelete: "cascade" }),
	amount: numeric("amount", { precision: 14, scale: 2 }).notNull(),
	currency: text("currency").notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true })
		.defaultNow()
		.notNull(),
});
