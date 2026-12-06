import {
	boolean,
	jsonb,
	pgTable,
	text,
	timestamp,
	unique,
	uuid,
} from "drizzle-orm/pg-core";
import { user } from "../auth-schema";

// Situations that keep coming before a kind of spending (#67). A row is kept
// when its pattern is no longer detected (`active` false, evidence emptied),
// so the id and the user's verdict survive. `key` is the detector's.
export const patterns = pgTable(
	"patterns",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		key: text("key").notNull(),
		active: boolean("active").default(true).notNull(),
		verdict: text("verdict", {
			enum: ["none", "yes", "tweak", "fine", "not_me"],
		})
			.default("none")
			.notNull(),
		// The detector's result; evidence is transaction ids only.
		data: jsonb("data").$type<Record<string, unknown>>().notNull(),
		// The last answer asked of the model, so it is not asked again.
		wording: jsonb("wording").$type<Record<string, unknown>>(),
		updatedAt: timestamp("updated_at", { withTimezone: true })
			.defaultNow()
			.notNull(),
	},
	(t) => [unique("patterns_user_key").on(t.userId, t.key)],
);

// What the last detection was computed from, per user.
export const patternRuns = pgTable("pattern_runs", {
	userId: text("user_id")
		.primaryKey()
		.references(() => user.id, { onDelete: "cascade" }),
	fingerprint: text("fingerprint").notNull(),
	learning: boolean("learning").notNull(),
	computedAt: timestamp("computed_at", { withTimezone: true }).notNull(),
});
