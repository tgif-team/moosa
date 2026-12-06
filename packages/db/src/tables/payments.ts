import { sql } from "drizzle-orm";
import {
	boolean,
	check,
	index,
	numeric,
	pgTable,
	text,
	timestamp,
	uniqueIndex,
	uuid,
} from "drizzle-orm/pg-core";
import { user } from "../auth-schema";
import { moneyIn } from "./money";
import { transactions } from "./transactions";

export const paymentGroups = pgTable(
	"payment_groups",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		name: text("name").notNull(),
		createdAt: timestamp("created_at", { withTimezone: true })
			.defaultNow()
			.notNull(),
	},
	(t) => [
		uniqueIndex("payment_groups_user_name_uq").on(
			sql`${t.userId}`,
			sql`lower(${t.name})`,
		),
	],
);

export const paymentPurposes = pgTable(
	"payment_purposes",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		transactionId: uuid("transaction_id").references(() => transactions.id, {
			onDelete: "cascade",
		}),
		moneyInId: uuid("money_in_id").references(() => moneyIn.id, {
			onDelete: "cascade",
		}),
		category: text("category"),
		note: text("note"),
		groupId: uuid("group_id").references(() => paymentGroups.id, {
			onDelete: "set null",
		}),
		noSplit: boolean("no_split").notNull().default(false),
		updatedAt: timestamp("updated_at", { withTimezone: true })
			.defaultNow()
			.notNull(),
	},
	(t) => [
		uniqueIndex("payment_purposes_transaction_uq").on(t.transactionId),
		uniqueIndex("payment_purposes_money_in_uq").on(t.moneyInId),
		check(
			"payment_purposes_one_target",
			sql`num_nonnulls(${t.transactionId}, ${t.moneyInId}) = 1`,
		),
	],
);

export const paymentOrigins = pgTable(
	"payment_origins",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		transactionId: uuid("transaction_id").references(() => transactions.id, {
			onDelete: "cascade",
		}),
		moneyInId: uuid("money_in_id").references(() => moneyIn.id, {
			onDelete: "cascade",
		}),
		category: text("category"),
		fixedCost: boolean("fixed_cost"),
	},
	(t) => [
		uniqueIndex("payment_origins_transaction_uq").on(t.transactionId),
		uniqueIndex("payment_origins_money_in_uq").on(t.moneyInId),
		check(
			"payment_origins_one_target",
			sql`num_nonnulls(${t.transactionId}, ${t.moneyInId}) = 1`,
		),
	],
);

export const paymentSplits = pgTable(
	"payment_splits",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		transactionId: uuid("transaction_id")
			.notNull()
			.references(() => transactions.id, { onDelete: "cascade" }),
		moneyInId: uuid("money_in_id").references(() => moneyIn.id, {
			onDelete: "cascade",
		}),
		amount: numeric("amount", { precision: 14, scale: 2 }).notNull(),
		currency: text("currency").notNull(),
		createdAt: timestamp("created_at", { withTimezone: true })
			.defaultNow()
			.notNull(),
	},
	(t) => [
		uniqueIndex("payment_splits_money_in_uq").on(t.moneyInId),
		index("payment_splits_transaction_idx").on(t.transactionId),
		index("payment_splits_user_idx").on(t.userId),
	],
);
