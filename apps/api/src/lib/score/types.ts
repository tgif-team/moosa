import type {
	ContextSnapshot,
	Goal,
	Money,
	PurchaseContextKind,
	Transaction,
} from "@moosa/shared";

/**
 * A Pause reflection, mirroring `DayReflection` from the Pause API
 * (apps/api/src/lib/pause/store.ts on feat/15-pause-api). Only the fields
 * the engine reads are required.
 */
export type ScoreReflection = {
	checkId?: string;
	category: string;
	alignment: "aligned" | "neutral" | "off_goal";
	decision: "continued" | "left";
	total: Money | null;
	reason: string;
	/** ISO datetime; the reflection counts on its local day. */
	reflectedAt: string;
	/** The purchase it led to, when known. Otherwise matched by day, category and amount. */
	transactionId?: string | null;
};

/** A calendar event that explains extra spending that day (trip, birthday, planned night out). */
export type ExceptionDay = {
	/** Local date, YYYY-MM-DD. */
	date: string;
	label: string;
	/** Extra spend expected on top of the usual. Without it the usual is multiplied by EXCEPTION_MULTIPLIER. */
	expectedExtra?: number;
};

/**
 * #145: a stored hard-day decision applied to one purchase (docs/SCORE.md
 * "Hard-day purchases"). `excuse`: counts as "Rough day" unless the user
 * picked a kind, and leaves the ask set; `reason` names the day's load.
 * `ask`: stays in the ask set with "Rough day" suggested.
 */
export type HardDayMark = { band: "excuse"; reason: string } | { band: "ask" };

/** An AI-made goal match: a bare goalId counts against the goal (limit subject, swap "avoid"). */
export type GoalMatch = string | { goalId: string; side: "avoid" | "prefer" };

export type ScoreInput = {
	/** The local day to review (normally yesterday), YYYY-MM-DD. */
	date: string;
	/** Defaults to Europe/Budapest. */
	timeZone?: string;
	/** True when `date` is the current local day, so reasons may say "today"; otherwise they name the weekday. */
	reviewIsToday?: boolean;
	/** Defaults to the goals' or transactions' currency, else HUF. Other currencies are ignored. */
	currency?: string;
	/**
	 * Every transaction from up to 90 days before `date` through the end of
	 * `date`, including imported or seeded history. Later ones are ignored.
	 */
	transactions: Transaction[];
	/** Context snapshots for those transactions (any subset). */
	contexts: ContextSnapshot[];
	/** Active goals. They are applied to the whole history window. */
	goals: Goal[];
	/** Pause reflections over the same window (not only the reviewed day). */
	reflections?: ScoreReflection[];
	/** Purchases marked as planned. Same as `purchaseContext` kind "planned". */
	plannedTransactionIds?: string[];
	/**
	 * transactionId → what the user said was going on (#65, docs/SCORE.md
	 * "Purchase context"). Code alone turns a kind into points; a kind can
	 * only soften a purchase's cost, never add one.
	 */
	purchaseContext?: Record<string, PurchaseContextKind>;
	fineLabels?: Record<string, string>;
	/**
	 * #145: transactionId → the hard-day decision's band (only purchases in
	 * the excuse or ask band are listed). Built by the review loader from
	 * stored decisions; a kind in `purchaseContext` always wins.
	 */
	hardDay?: Record<string, HardDayMark>;
	/** Planned exception days over the same window. */
	exceptionDays?: ExceptionDay[];
	/** Rent, bills and other fixed costs, left out of flexible spending. */
	fixedCosts?: {
		transactionIds?: string[];
		categories?: string[];
	};
	/** transactionId → goals it counts toward. Overrides the rules for every transaction listed. */
	goalMatches?: Record<string, GoalMatch[]>;
	/** goal id → money saved toward a save_toward goal this period (`savingFor`). Only the check-in reads it, never the score. */
	saving?: Record<string, { saved: string; from: string }>;
};
