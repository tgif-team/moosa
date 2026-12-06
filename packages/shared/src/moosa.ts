import { z } from "zod";
import { checkinFeelSchema, checkinTagSchema } from "./checkin";
import { dateSchema, dateTimeSchema, idSchema, moneySchema } from "./common";
import { DAY_EVENT_TITLE_MAX } from "./days";
import { type CreateGoal, createGoalSchema } from "./goal";
import { paymentSideSchema } from "./payments";
import { purchaseContextKindSchema } from "./purchase-context";
import { TRIP_AMOUNT_MAX, TRIP_TITLE_MAX, tripLineKeySchema } from "./trips";

export const MOOSA_SENDER_ID = "moosa";

export const moosaKindSchema = z.enum([
	"pause",
	"purchase",
	"nudge",
	"noticed",
]);

/** A real place to eat that a nudge can name (#72). */
export const moosaOptionSchema = z.object({
	placeId: z.string().min(1),
	name: z.string().min(1),
	price: moneySchema,
	walkMinutes: z.number().int().nonnegative(),
	line: z.string().min(1).max(300),
});

export type MoosaOption = z.infer<typeof moosaOptionSchema>;

export const moosaMessageSchema = z.object({
	v: z.literal(1),
	id: idSchema,
	kind: moosaKindSchema,
	body: z.string().min(1).max(300),
	goalWords: z.string().nullable(),
	evidence: z.string().nullable(),
	/** Absent or null when no place fits. */
	option: moosaOptionSchema.nullish(),
	createdAt: dateTimeSchema,
});

export type MoosaMessage = z.infer<typeof moosaMessageSchema>;

/** Where the phone is now (#147): picks a place by distance; not stored. */
export const positionSchema = z.object({
	lat: z.number().min(-90).max(90),
	lng: z.number().min(-180).max(180),
});

export const demoNudgeSchema = z.object({
	at: z.iso.datetime({ offset: true }).optional(),
	force: z.boolean().optional(),
	moment: z.literal("tuesday").optional(),
	position: positionSchema.optional(),
});

/** The app came to the front (#147). The position goes in the body only. */
export const moosaOpenSchema = z.object({
	position: positionSchema.optional(),
});

export const pushTokenSchema = z.object({
	token: z.string().regex(/^Expo(nent)?PushToken\[.+\]$/),
});

export const MOOSA_QUESTION_MAX = 300;

export const moosaAnswerReasonSchema = z.enum([
	"answered",
	"busy",
	"too_long",
	"ai_off",
	"advice",
	"off_topic",
	"no_data",
	"goal",
	"not_in_data",
	"today_pending",
	"unavailable",
	"blocked",
	"clarify",
]);

export type MoosaAnswerReason = z.infer<typeof moosaAnswerReasonSchema>;

export const moosaAnswerSchema = z.object({
	type: z.literal("answer"),
	body: z.string().min(1).max(1200),
	reason: moosaAnswerReasonSchema.optional().catch(undefined),
	suggestions: z
		.array(z.string().min(1).max(MOOSA_QUESTION_MAX))
		.max(3)
		.optional()
		.catch(undefined),
	open: z.literal("questions").optional().catch(undefined),
});

export type MoosaAnswer = z.infer<typeof moosaAnswerSchema>;

export const inboxRefreshSchema = z.object({ type: z.literal("refresh") });

export const MOOSA_ACTION_TYPES = [
	"purchase_context",
	"goal_add",
	"goal_update",
	"goal_remove",
	"pattern_answer",
	"payment_set",
	"rule_set",
	"split",
	"split_remove",
	"group_set",
	"checkin_set",
	"purchase_add",
	"purchase_remove",
	"budget_set",
	"event_add",
	"event_remove",
	"step_said",
	"balance_set",
	"trip_add",
	"trip_remove",
	"trip_bucket",
	"trip_line",
	"trip_match",
] as const;

export type MoosaActionType = (typeof MOOSA_ACTION_TYPES)[number];

export function isGoalAction(type: MoosaActionType): boolean {
	return (
		type === "goal_add" || type === "goal_update" || type === "goal_remove"
	);
}

export const moosaActionSchema = z.discriminatedUnion("type", [
	z.object({
		type: z.literal("purchase_context"),
		transactionId: idSchema,
		kind: purchaseContextKindSchema.nullable(),
		note: z.string().max(280).nullable(),
	}),
	z.object({
		type: z.literal("goal_add"),
		id: idSchema.optional(),
		goal: createGoalSchema,
	}),
	z.object({
		type: z.literal("goal_update"),
		goalId: idSchema,
		goal: createGoalSchema,
	}),
	z.object({ type: z.literal("goal_remove"), goalId: idSchema }),
	z.object({
		type: z.literal("pattern_answer"),
		patternId: idSchema,
		verdict: z.enum(["yes", "tweak", "fine", "none"]),
		restore: z.boolean().optional(),
	}),
	z.object({
		type: z.literal("payment_set"),
		side: paymentSideSchema,
		id: idSchema,
		category: z.string().max(40).nullable().optional(),
		note: z.string().max(280).nullable().optional(),
		group: z.string().trim().min(1).max(60).nullable().optional(),
		noSplit: z.boolean().optional(),
	}),
	z.object({
		type: z.literal("rule_set"),
		like: z.object({ side: paymentSideSchema, id: idSchema }),
		category: z.string().max(40).nullable(),
		note: z.string().max(280).nullable(),
		goalId: idSchema.nullable().optional(),
	}),
	z.object({
		type: z.literal("split"),
		transactionId: idSchema,
		moneyInId: idSchema.nullable(),
		amount: z
			.string()
			.regex(/^\d+(\.\d{1,2})?$/)
			.nullable(),
	}),
	z.object({ type: z.literal("split_remove"), splitId: idSchema }),
	z.object({
		type: z.literal("group_set"),
		groupId: idSchema,
		name: z.string().trim().min(1).max(60),
	}),
	z.object({
		type: z.literal("checkin_set"),
		date: dateSchema,
		feel: checkinFeelSchema.nullable(),
		tags: z.array(checkinTagSchema).max(3),
	}),
	z.object({
		type: z.literal("purchase_add"),
		id: idSchema.optional(),
		amount: moneySchema,
		merchant: z.string().trim().min(1).max(60),
		category: z.string().max(40).nullable(),
		date: dateSchema,
	}),
	z.object({ type: z.literal("purchase_remove"), transactionId: idSchema }),
	z.object({
		type: z.literal("budget_set"),
		amount: z.number().int().positive().max(100_000_000).nullable(),
		currency: z.string().length(3),
	}),
	z.object({
		type: z.literal("event_add"),
		date: dateSchema,
		title: z.string().trim().min(1).max(DAY_EVENT_TITLE_MAX),
		startMin: z.number().int().min(0).max(1439).nullable(),
		endMin: z.number().int().min(1).max(2880).nullable(),
	}),
	z.object({ type: z.literal("event_remove"), eventId: idSchema }),
	z.object({
		type: z.literal("step_said"),
		id: idSchema,
		said: z.enum(["yes", "not_this_time"]).nullable(),
	}),
	z.object({
		type: z.literal("balance_set"),
		amount: z
			.number()
			.finite()
			.min(-100_000_000)
			.max(10_000_000_000)
			.nullable(),
		currency: z.string().length(3),
		anchorId: idSchema.optional(),
	}),
	z.object({
		type: z.literal("trip_add"),
		title: z.string().trim().min(1).max(TRIP_TITLE_MAX),
		from: dateSchema,
		to: dateSchema,
	}),
	z.object({ type: z.literal("trip_remove"), tripId: idSchema }),
	z.object({
		type: z.literal("trip_bucket"),
		tripId: idSchema,
		on: z.boolean(),
	}),
	z.object({
		type: z.literal("trip_line"),
		tripId: idSchema,
		line: tripLineKeySchema,
		amount: z.number().int().min(0).max(TRIP_AMOUNT_MAX),
	}),
	z.object({
		type: z.literal("trip_match"),
		tripId: idSchema,
		transactionId: idSchema,
		answer: z.enum(["in", "out"]).nullable(),
	}),
]);

export type MoosaAction = z.infer<typeof moosaActionSchema>;

export const moosaProposalSchema = z.object({
	type: z.literal("proposal"),
	asked: z.number().int().nonnegative(),
	body: z.string().min(1).max(600),
	title: z.string().min(1).max(300),
	detail: z.string().max(300).nullable(),
	confirm: z.string().min(1).max(40),
	action: moosaActionSchema,
	undoes: z.number().int().nonnegative().optional(),
});

export type MoosaProposal = z.infer<typeof moosaProposalSchema>;

export type MoosaCard = Omit<MoosaProposal, "type" | "asked">;

/**
 * The user's tap on a card. On a goal_add or goal_update card the app may send
 * the goal as the user edited it. `goal` is checked by the server, not here,
 * so a confirm with an unfinished edit is still a confirm (and is refused
 * calmly) instead of being read as a question.
 */
export const moosaConfirmSchema = z.object({
	type: z.literal("confirm"),
	seq: z.number().int().nonnegative(),
	goal: z.unknown().optional(),
});

export type MoosaConfirm = {
	type: "confirm";
	seq: number;
	goal?: CreateGoal;
};

/** The confirm message the app sends; `goal` only when the user edited it. */
export function confirmMessage(seq: number, goal?: CreateGoal | null): string {
	const m: MoosaConfirm = goal
		? { type: "confirm", seq, goal }
		: { type: "confirm", seq };
	return JSON.stringify(m);
}

export const moosaResultSchema = z.object({
	type: z.literal("result"),
	seq: z.number().int().nonnegative(),
	ok: z.boolean(),
	body: z.string().min(1).max(600),
	action: z.enum(MOOSA_ACTION_TYPES).nullable(),
	undo: moosaActionSchema.nullable().optional(),
	stamp: z.string().max(64).optional(),
	undid: z.number().int().nonnegative().optional(),
});

export type MoosaResult = z.infer<typeof moosaResultSchema>;

export const moosaDoSchema = z.object({
	type: z.literal("do"),
	action: moosaActionSchema,
});

export const moosaUndoSchema = z.object({
	type: z.literal("undo"),
	seq: z.number().int().nonnegative(),
});

export const MOOSA_PROPOSAL_TTL_MS = 24 * 3_600_000;

export function parseMoosaCard(
	content: string,
):
	| MoosaProposal
	| MoosaResult
	| z.infer<typeof moosaConfirmSchema>
	| z.infer<typeof moosaDoSchema>
	| z.infer<typeof moosaUndoSchema>
	| null {
	let json: unknown;
	try {
		json = JSON.parse(content);
	} catch {
		return null;
	}
	const type = (json as { type?: unknown } | null)?.type;
	const schema =
		type === "proposal"
			? moosaProposalSchema
			: type === "confirm"
				? moosaConfirmSchema
				: type === "result"
					? moosaResultSchema
					: type === "do"
						? moosaDoSchema
						: type === "undo"
							? moosaUndoSchema
							: null;
	const parsed = schema?.safeParse(json);
	return parsed?.success ? parsed.data : null;
}

export const MOOSA_VIEWING_SCREENS = [
	"today",
	"money",
	"goals",
	"days",
	"purchase",
	"pauses",
	"week",
	"day",
] as const;

/**
 * #236: the screen or item the user had open when they asked. `label` is
 * display text only; the server resolves `transactionId` itself.
 */
export const moosaViewingSchema = z.object({
	screen: z.enum(MOOSA_VIEWING_SCREENS),
	label: z.string().trim().min(1).max(80),
	transactionId: idSchema.optional(),
	date: z
		.string()
		.regex(/^\d{4}-\d{2}-\d{2}$/)
		.optional(),
});

export type MoosaViewing = z.infer<typeof moosaViewingSchema>;

/** #236: a question sent with what the user was looking at. */
export const moosaAskSchema = z.object({
	type: z.literal("ask"),
	text: z.string(),
	viewing: moosaViewingSchema,
});

export type MoosaAsk = z.infer<typeof moosaAskSchema>;

/** A user's inbox message: an ask envelope, or plain text. Never throws. */
export function parseUserMessage(content: string): {
	text: string;
	viewing: MoosaViewing | null;
} {
	let json: unknown;
	try {
		json = JSON.parse(content);
	} catch {
		return { text: content, viewing: null };
	}
	const parsed = moosaAskSchema.safeParse(json);
	return parsed.success
		? { text: parsed.data.text, viewing: parsed.data.viewing }
		: { text: content, viewing: null };
}

export function askEnvelope(text: string, viewing: MoosaViewing): string {
	const ask: MoosaAsk = { type: "ask", text, viewing };
	return JSON.stringify(ask);
}
