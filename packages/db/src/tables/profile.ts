import {
	boolean,
	date,
	index,
	integer,
	jsonb,
	pgTable,
	text,
	timestamp,
	uuid,
} from "drizzle-orm/pg-core";
import { user } from "../auth-schema";
import { transactions } from "./transactions";

/** Hobbies and regular activities from onboarding, used as context. */
export const userActivities = pgTable("user_activities", {
	userId: text("user_id")
		.primaryKey()
		.references(() => user.id, { onDelete: "cascade" }),
	chips: jsonb("chips").$type<string[]>().notNull(),
	note: text("note").notNull().default(""),
	updatedAt: timestamp("updated_at", { withTimezone: true })
		.defaultNow()
		.notNull(),
});

/**
 * One row per real (non dry-run) history import. Only counts and the covered
 * period: the file and its rows are never stored. The covered days count as
 * learning days (docs/SCORE.md, "Head start").
 */
export const importRuns = pgTable(
	"import_runs",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		layout: text("layout").notNull(),
		periodFrom: date("period_from"),
		periodTo: date("period_to"),
		imported: integer("imported").notNull(),
		duplicates: integer("duplicates").notNull(),
		skipped: jsonb("skipped").$type<Record<string, number>>().notNull(),
		createdAt: timestamp("created_at", { withTimezone: true })
			.defaultNow()
			.notNull(),
	},
	(t) => [index("import_runs_user_idx").on(t.userId)],
);

/**
 * Extra facts about a transaction that the shared transaction shape does not
 * carry. Kept beside `transactions` so that table stays unchanged.
 */
export const transactionFlags = pgTable("transaction_flags", {
	transactionId: uuid("transaction_id")
		.primaryKey()
		.references(() => transactions.id, { onDelete: "cascade" }),
	/** Rent, utilities, phone, insurance, subscriptions: excluded from the score. */
	fixedCost: boolean("fixed_cost").notNull().default(false),
	/** The source only had a date, so the stored time (12:00 local) is not real. */
	dateOnly: boolean("date_only").notNull().default(false),
	importRunId: uuid("import_run_id").references(() => importRuns.id, {
		onDelete: "set null",
	}),
});
