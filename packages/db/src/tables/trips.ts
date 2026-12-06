import {
	date,
	index,
	jsonb,
	pgTable,
	text,
	timestamp,
	uniqueIndex,
	uuid,
} from "drizzle-orm/pg-core";
import { user } from "../auth-schema";
import { goals } from "./goals";
import { paymentGroups } from "./payments";
import { transactions } from "./transactions";

/**
 * Trips (#269): a few days away with a forecast cost. The bucket is a
 * saving goal (`goalId`), so safe to spend and Goals count it as one; the
 * trip's purchases also total up in a #234 payment group (`groupId`).
 */
export const trips = pgTable(
	"trips",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		title: text("title").notNull(),
		/** "ski", "city", "beach", "festival" or "other". */
		kind: text("kind").notNull(),
		from: date("from", { mode: "string" }).notNull(),
		to: date("to", { mode: "string" }).notNull(),
		currency: text("currency").notNull().default("HUF"),
		/** The forecast lines (`tripLineSchema`), the user's edits kept in place. */
		lines: jsonb("lines").notNull(),
		goalId: uuid("goal_id").references(() => goals.id, {
			onDelete: "set null",
		}),
		groupId: uuid("group_id").references(() => paymentGroups.id, {
			onDelete: "set null",
		}),
		/** What the user said they put aside, in whole units: [{ date, amount }]. */
		asides: jsonb("asides")
			.$type<{ date: string; amount: number }[]>()
			.notNull()
			.default([]),
		createdAt: timestamp("created_at", { withTimezone: true })
			.defaultNow()
			.notNull(),
		updatedAt: timestamp("updated_at", { withTimezone: true })
			.defaultNow()
			.notNull(),
	},
	(t) => [index("trips_user_idx").on(t.userId, t.from)],
);

/** The user's answer on one purchase: part of the trip ("in") or not ("out"). */
export const tripMatches = pgTable(
	"trip_matches",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		tripId: uuid("trip_id")
			.notNull()
			.references(() => trips.id, { onDelete: "cascade" }),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		transactionId: uuid("transaction_id")
			.notNull()
			.references(() => transactions.id, { onDelete: "cascade" }),
		answer: text("answer", { enum: ["in", "out"] }).notNull(),
		createdAt: timestamp("created_at", { withTimezone: true })
			.defaultNow()
			.notNull(),
	},
	(t) => [
		uniqueIndex("trip_matches_trip_tx_idx").on(t.tripId, t.transactionId),
	],
);
