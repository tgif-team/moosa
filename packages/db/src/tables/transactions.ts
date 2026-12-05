import {
	index,
	numeric,
	pgTable,
	text,
	timestamp,
	uuid,
} from "drizzle-orm/pg-core";
import { user } from "../auth-schema";

export const transactions = pgTable(
	"transactions",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		amount: numeric("amount", { precision: 14, scale: 2 }).notNull(),
		currency: text("currency").notNull(),
		merchantRaw: text("merchant_raw").notNull(),
		merchantName: text("merchant_name"),
		category: text("category"),
		occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull(),
		source: text("source", {
			enum: ["seed", "injected", "notification", "manual", "import", "bank"],
		}).notNull(),
		// Used to build the context snapshot; not part of the wire transaction.
		locationType: text("location_type", {
			enum: ["campus", "home", "gym", "other"],
		}),
	},
	(t) => [index("transactions_user_time_idx").on(t.userId, t.occurredAt)],
);
