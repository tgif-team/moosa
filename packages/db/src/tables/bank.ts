import {
	boolean,
	date,
	index,
	integer,
	numeric,
	pgTable,
	text,
	timestamp,
	uniqueIndex,
	uuid,
} from "drizzle-orm/pg-core";
import { user } from "../auth-schema";
import { transactions } from "./transactions";

/**
 * Bank connections through Enable Banking (#46). Purchases land in
 * `transactions` with source "bank"; these tables only remember where they
 * came from. No full account number is stored.
 */
export const bankConnections = pgTable(
	"bank_connections",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		bank: text("bank").notNull(),
		country: text("country").notNull(),
		/** Enable Banking session; useless without our application's private key. */
		sessionId: text("session_id").notNull(),
		validUntil: timestamp("valid_until", { withTimezone: true }).notNull(),
		expired: boolean("expired").notNull().default(false),
		lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
		lastAttemptAt: timestamp("last_attempt_at", { withTimezone: true }),
		/** Set after a rate limit: no automatic fetch before this. */
		backoffUntil: timestamp("backoff_until", { withTimezone: true }),
		/** First day a successful fetch covered: these days count as data days. */
		fetchedFrom: date("fetched_from"),
		/** Enable Banking application it was made with (#74): "default" or "production". */
		setup: text("setup").notNull().default("default"),
		createdAt: timestamp("created_at", { withTimezone: true })
			.defaultNow()
			.notNull(),
	},
	(t) => [uniqueIndex("bank_connections_user_bank_idx").on(t.userId, t.bank)],
);

export const bankAccounts = pgTable(
	"bank_accounts",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		connectionId: uuid("connection_id")
			.notNull()
			.references(() => bankConnections.id, { onDelete: "cascade" }),
		/** The bank's id for this login; it changes on every reconnect. */
		uid: text("uid").notNull(),
		/** Hash that stays the same across reconnects. */
		identity: text("identity").notNull(),
		last4: text("last4").notNull().default(""),
		currency: text("currency"),
		/**
		 * The bank's account type (#307), ISO 20022 cash account type: CACC
		 * current, SVGS savings, CARD, LOAN… Null when the bank didn't say.
		 */
		kind: text("kind"),
	},
	(t) => [
		uniqueIndex("bank_accounts_identity_idx").on(t.connectionId, t.identity),
	],
);

/** One row per bank entry already handled, so a sync never adds it twice. */
export const bankEntries = pgTable(
	"bank_entries",
	{
		accountId: uuid("account_id")
			.notNull()
			.references(() => bankAccounts.id, { onDelete: "cascade" }),
		refHash: text("ref_hash").notNull(),
		transactionId: uuid("transaction_id")
			.notNull()
			.references(() => transactions.id, { onDelete: "cascade" }),
		/** False when it matched a purchase we already had: disconnect keeps that. */
		owned: boolean("owned").notNull(),
		/** Not booked yet: the bank may still change or drop it. */
		pending: boolean("pending").notNull().default(false),
		/** The account's balance right after this entry, when the bank gives it (#307). */
		balanceAfter: numeric("balance_after", { precision: 14, scale: 2 }),
	},
	(t) => [
		uniqueIndex("bank_entries_ref_idx").on(t.accountId, t.refHash),
		index("bank_entries_transaction_idx").on(t.transactionId),
	],
);

/**
 * A bank login in progress. Single use, short lived. Once used it is kept
 * with its result for a while, so the app can safely send it again.
 */
export const bankAuthStates = pgTable("bank_auth_states", {
	state: text("state").primaryKey(),
	userId: text("user_id")
		.notNull()
		.references(() => user.id, { onDelete: "cascade" }),
	bank: text("bank").notNull(),
	country: text("country").notNull(),
	returnUrl: text("return_url").notNull(),
	/** Which Enable Banking application the login was started with (#74). */
	setup: text("setup").notNull().default("default"),
	expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
	/** When /complete took it; null while unused. */
	consumedAt: timestamp("consumed_at", { withTimezone: true }),
	connectionId: uuid("connection_id").references(() => bankConnections.id, {
		onDelete: "cascade",
	}),
	/** The first fetch's result, for a repeated /complete. */
	imported: integer("imported").notNull().default(0),
	linked: integer("linked").notNull().default(0),
	warning: text("warning"),
});
