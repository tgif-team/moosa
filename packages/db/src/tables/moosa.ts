import { sql } from "drizzle-orm";
import {
	index,
	integer,
	jsonb,
	pgTable,
	text,
	timestamp,
	uniqueIndex,
	uuid,
} from "drizzle-orm/pg-core";
import { user } from "../auth-schema";
import { goals } from "./goals";

export type MoosaTrigger =
	| { type: "reflection"; checkId: string }
	| { type: "purchase"; transactionId: string }
	| { type: "demo"; at: string; forced: boolean }
	| { type: "open" }
	// A recognised pattern about to repeat; `day` is local YYYY-MM-DD.
	| { type: "pattern"; patternId: string; day: string };

export const moosaMessages = pgTable(
	"moosa_messages",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		kind: text("kind", { enum: ["pause", "purchase", "nudge"] }).notNull(),
		trigger: jsonb("trigger").$type<MoosaTrigger>().notNull(),
		decision: jsonb("decision").$type<Record<string, unknown>>(),
		body: text("body").notNull(),
		goalId: uuid("goal_id").references(() => goals.id, {
			onDelete: "set null",
		}),
		evidence: text("evidence"),
		dotwireSeq: integer("dotwire_seq"),
		outcome: text("outcome", { enum: ["followed", "ignored"] }),
		createdAt: timestamp("created_at", { withTimezone: true })
			.defaultNow()
			.notNull(),
	},
	(t) => [
		index("moosa_messages_user_time_idx").on(t.userId, t.createdAt),
		uniqueIndex("moosa_messages_purchase_uq")
			.on(sql`(${t.trigger}->>'transactionId')`)
			.where(sql`${t.kind} = 'purchase'`),
	],
);

export const pushTokens = pgTable(
	"push_tokens",
	{
		token: text("token").primaryKey(),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		updatedAt: timestamp("updated_at", { withTimezone: true })
			.defaultNow()
			.notNull(),
	},
	(t) => [index("push_tokens_user_idx").on(t.userId)],
);
