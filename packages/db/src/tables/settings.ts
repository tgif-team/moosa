import { boolean, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { user } from "../auth-schema";

/**
 * Per-user settings. No row means every default. `aiUsesPurchaseDetails`
 * (on by default, Péter 5 Dec): the AI may read the user's purchases for the
 * habits it notices, the daily insight and the Pause question. Off: those
 * use the rule wording and nothing about purchases goes to the AI.
 */
export const userSettings = pgTable("user_settings", {
	userId: text("user_id")
		.primaryKey()
		.references(() => user.id, { onDelete: "cascade" }),
	aiUsesPurchaseDetails: boolean("ai_uses_purchase_details")
		.notNull()
		.default(true),
	updatedAt: timestamp("updated_at", { withTimezone: true })
		.defaultNow()
		.notNull(),
});
