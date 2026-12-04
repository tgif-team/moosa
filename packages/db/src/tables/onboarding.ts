import { pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { user } from "../auth-schema";

/**
 * Onboarding answers with no other home (issue #12), one row per user.
 * Goals and the "normal week" chips are stored by their own features.
 * A skipped question stays null; keys come from packages/shared/onboarding.ts.
 */
export const userOnboarding = pgTable("user_onboarding", {
	userId: text("user_id")
		.primaryKey()
		.references(() => user.id, { onDelete: "cascade" }),
	/** Furthest step reached, so a reopened app resumes there. */
	step: text("step").notNull().default("welcome"),
	/** Monthly spending range, rent excluded (e.g. "100k_150k", "not_sure"). */
	typicalSpending: text("typical_spending"),
	/** End-of-month position (e.g. "about_even", "prefer_not_to_say"). */
	leftOver: text("left_over"),
	completedAt: timestamp("completed_at", { withTimezone: true }),
	updatedAt: timestamp("updated_at", { withTimezone: true })
		.defaultNow()
		.notNull(),
});
