import {
	index,
	jsonb,
	pgTable,
	text,
	timestamp,
	uuid,
} from "drizzle-orm/pg-core";
import { user } from "../auth-schema";

type Money = { amount: string; currency: string };
type CheckItem = { name: string; price: Money | null };

// One row per MoosPause checkout pause (issue #15).
export const purchaseChecks = pgTable(
	"purchase_checks",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		site: text("site").notNull(),
		pageTitle: text("page_title").notNull(),
		items: jsonb("items").$type<CheckItem[]>().notNull(),
		total: jsonb("total").$type<Money | null>(),
		category: text("category").notNull(),
		alignment: text("alignment")
			.$type<"aligned" | "neutral" | "off_goal">()
			.notNull(),
		question: text("question").notNull(),
		goalWords: text("goal_words"),
		questionSource: text("question_source").$type<"rules" | "llm">().notNull(),
		createdAt: timestamp("created_at", { withTimezone: true })
			.defaultNow()
			.notNull(),
	},
	(t) => [index("purchase_checks_user_created_idx").on(t.userId, t.createdAt)],
);

// The user's one-sentence reason and decision: at most one per check.
export const purchaseReflections = pgTable("purchase_reflections", {
	id: uuid("id").defaultRandom().primaryKey(),
	checkId: uuid("check_id")
		.notNull()
		.unique()
		.references(() => purchaseChecks.id, { onDelete: "cascade" }),
	userId: text("user_id")
		.notNull()
		.references(() => user.id, { onDelete: "cascade" }),
	reason: text("reason").notNull(),
	decision: text("decision").$type<"continued" | "left">().notNull(),
	createdAt: timestamp("created_at", { withTimezone: true })
		.defaultNow()
		.notNull(),
});
