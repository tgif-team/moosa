import {
	db,
	desc,
	eq,
	type MoosaTrigger,
	moosaMessages,
	purchaseChecks,
	purchaseReflections,
	sql,
	transactionFlags,
	transactions,
} from "@moosa/db";
import {
	MOOSA_SENDER_ID,
	type Money,
	type MoosaMessage,
	type Pattern,
} from "@moosa/shared";
import { z } from "zod";
import { type Answer, decide } from "../decide";
import { askOrNull } from "../llm-seam";
import { formatMoney } from "../money";
import { hiddenKeys, maskPeople } from "../money/store";
import { loadPatternDay } from "../notify/pattern-load";
import { patternBody } from "../notify/pattern-text";
import { getUserGoals } from "../pause/goals";
import { keptLine, loadRoom } from "../pause/room";
import { inferCategory, matchGoals } from "../pause/rules";
import { isPendingDeletion } from "../pending-deletion";
import { aiUsesPurchaseDetails } from "../settings";
import type { Position } from "./alternatives";
import { loadNow } from "./now";
import { composeNudge, guardNudge } from "./nudge";
import { loadOption, loadPauseOption } from "./option";

const LOOP_WINDOW_MS = 3 * 3_600_000;
const JUST_NOW_MS = 30 * 60_000;
const MAX_PURCHASE_MESSAGES_PER_SYNC = 3;
const LOOP_CONFIDENCE = 0.5;

export const PURCHASE_FOLLOW_TASK =
	"Write one short, warm line (max 120 characters) noticing that the user's new purchase fits their goal. Quote goalWords exactly in double quotes if given. No numbers. Never mention food quality, health or bodies.";

type Kind = "pause" | "purchase" | "nudge";

export type SpeakResult =
	| { sent: false; reason: string; decision?: unknown }
	| {
			sent: true;
			delivered: boolean;
			message: MoosaMessage;
			decision?: unknown;
	  };

export type SpeakDeps = {
	loadNow: typeof loadNow;
	composeNudge: typeof composeNudge;
	loadOption: typeof loadOption;
	loadPauseOption: typeof loadPauseOption;
	/** An active pattern not marked "fine", with the goal that covers it. */
	findPattern(
		userId: string,
		patternId: string,
		at: Date,
	): Promise<{
		pattern: Pattern;
		goal: { id: string; words: string } | null;
	} | null>;
	findCheck(
		userId: string,
		checkId: string,
	): Promise<{
		site: string;
		decision: "continued" | "left";
		keptLine?: string | null;
		/** True when the basket is clothes: a shop nearby may be named (#147). */
		clothes?: boolean;
		total?: Money | null;
	} | null>;
	findTransaction(
		userId: string,
		id: string,
	): Promise<{
		id: string;
		amount: string;
		currency: string;
		merchantName: string | null;
		category: string | null;
	} | null>;
	openNudge(
		userId: string,
		since: Date,
	): Promise<{
		id: string;
		goalWords: string | null;
		usualCategory: string | null;
		goalId: string | null;
	} | null>;
	setOutcome(messageId: string, outcome: "followed" | "ignored"): Promise<void>;
	/** "Let the AI read your purchase details". Off: no AI sees the purchase. */
	aiOn(userId: string): Promise<boolean>;
	insertMessage(
		row: typeof moosaMessages.$inferInsert,
	): Promise<{ id: string; createdAt: Date } | null>;
	setSeq(messageId: string, seq: number): Promise<void>;
	deliver(userId: string, content: string): Promise<number>;
	decide: typeof decide;
	ask(
		task: string,
		input: Record<string, unknown>,
	): Promise<{ body: string } | null>;
};

export const pauseBody = (
	site: string,
	decision: "continued" | "left",
	keptLine?: string | null,
) =>
	decision === "left"
		? `You left the ${site} order. Nice pause.${keptLine ? ` ${keptLine}` : ""}`
		: "Saved your reason. Enjoy it.";

export const purchaseBody = (t: {
	amount: string;
	currency: string;
	merchantName: string | null;
}) =>
	`${t.merchantName ?? "A purchase"}, ${formatMoney(Math.abs(Number(t.amount)), t.currency)}`;

const defaults: SpeakDeps = {
	loadNow,
	composeNudge,
	loadOption,
	loadPauseOption,
	findPattern: async (userId, patternId, at) => {
		const { patterns, data } = await loadPatternDay(userId, at);
		const pattern = patterns.find((p) => p.id === patternId);
		if (!pattern) return null;
		const goal = data.goals.find((g) => g.id === pattern.coveredByGoalId);
		return {
			pattern,
			goal: goal ? { id: goal.id, words: goal.originalWords } : null,
		};
	},
	findCheck: async (userId, checkId) => {
		const [row] = await db
			.select({
				site: purchaseChecks.site,
				decision: purchaseReflections.decision,
				pageTitle: purchaseChecks.pageTitle,
				items: purchaseChecks.items,
				total: purchaseChecks.total,
			})
			.from(purchaseChecks)
			.innerJoin(
				purchaseReflections,
				eq(purchaseReflections.checkId, purchaseChecks.id),
			)
			.where(
				sql`${purchaseChecks.id} = ${checkId} and ${purchaseChecks.userId} = ${userId}`,
			)
			.limit(1);
		if (!row) return null;
		const { tags } = inferCategory(
			row.site,
			row.items.map((i) => i.name),
			row.pageTitle,
		);
		let kept: string | null = null;
		if (row.decision === "left") {
			try {
				const room = await loadRoom(
					userId,
					matchGoals(tags, await getUserGoals(userId)),
					row.total,
				);
				kept = room ? keptLine(room) : null;
			} catch {
				kept = null;
			}
		}
		return {
			site: row.site,
			decision: row.decision,
			keptLine: kept,
			clothes: tags.includes("clothing"),
			total: row.total,
		};
	},
	findTransaction: async (userId, id) => {
		const [row] = await db
			.select({
				id: transactions.id,
				amount: transactions.amount,
				currency: transactions.currency,
				merchantName: transactions.merchantName,
				category: transactions.category,
				merchantRaw: transactions.merchantRaw,
				source: transactions.source,
			})
			.from(transactions)
			.where(
				sql`${transactions.id} = ${id} and ${transactions.userId} = ${userId}`,
			)
			.limit(1);
		// #199: a private person's name never reaches the AI (or a lock screen).
		return row
			? (maskPeople([row], await hiddenKeys(userId))[0] ?? null)
			: null;
	},
	openNudge: async (userId, since) => {
		const [row] = await db
			.select({
				id: moosaMessages.id,
				decision: moosaMessages.decision,
				goalId: moosaMessages.goalId,
			})
			.from(moosaMessages)
			.where(
				sql`${moosaMessages.userId} = ${userId} and ${moosaMessages.kind} = 'nudge' and ${moosaMessages.outcome} is null and ${moosaMessages.createdAt} >= ${since.toISOString()}`,
			)
			.orderBy(desc(moosaMessages.createdAt))
			.limit(1);
		if (!row) return null;
		const d = row.decision ?? {};
		return {
			id: row.id,
			goalWords: typeof d.goalWords === "string" ? d.goalWords : null,
			usualCategory: typeof d.outcome === "string" ? d.outcome : null,
			goalId: row.goalId,
		};
	},
	aiOn: aiUsesPurchaseDetails,
	setOutcome: async (messageId, outcome) => {
		await db
			.update(moosaMessages)
			.set({ outcome })
			.where(eq(moosaMessages.id, messageId));
	},
	insertMessage: async (row) => {
		const insert = async (on: Pick<typeof db, "insert">) => {
			const [inserted] = await on
				.insert(moosaMessages)
				.values(row)
				.onConflictDoNothing()
				.returning({
					id: moosaMessages.id,
					createdAt: moosaMessages.createdAt,
				});
			return inserted ?? null;
		};
		const { trigger } = row;
		if (trigger.type !== "pattern") return insert(db);
		// Once per pattern per day, also when two servers tick at the same time:
		// no unique index covers this, so the check holds a lock.
		return db.transaction(async (tx) => {
			await tx.execute(
				sql`select pg_advisory_xact_lock(hashtextextended(${`pattern-heads-up:${row.userId}`}, 0))`,
			);
			const [sent] = await tx
				.select({ id: moosaMessages.id })
				.from(moosaMessages)
				.where(
					sql`${moosaMessages.userId} = ${row.userId} and ${moosaMessages.trigger}->>'type' = 'pattern' and ${moosaMessages.trigger}->>'patternId' = ${trigger.patternId} and ${moosaMessages.trigger}->>'day' = ${trigger.day}`,
				)
				.limit(1);
			return sent ? null : insert(tx);
		});
	},
	setSeq: async (messageId, seq) => {
		await db
			.update(moosaMessages)
			.set({ dotwireSeq: seq })
			.where(eq(moosaMessages.id, messageId));
	},
	deliver: async (userId, content) => {
		const { dotwire, inboxRoomId } = await import("../../dotwire");
		const roomId = inboxRoomId(userId);
		await dotwire.addRoomMembers(roomId, [userId, MOOSA_SENDER_ID]);
		return (await dotwire.sendAsUser(roomId, MOOSA_SENDER_ID, content)).seq;
	},
	decide,
	ask: (task, input) =>
		askOrNull({ task, input, schema: z.object({ body: z.string() }) }),
};

const loopFallback = {
	loop: {
		type: "choice",
		choice: "unrelated",
		confidence: 0,
		probabilities: {},
	},
} satisfies Record<string, Answer>;

export async function speak(
	userId: string,
	trigger: MoosaTrigger,
	/** `position` picks the place by distance (#147); it is never stored. */
	opts: { at?: Date; force?: boolean; position?: Position | null } = {},
	deps: Partial<SpeakDeps> = {},
): Promise<SpeakResult> {
	const d: SpeakDeps = { ...defaults, ...deps };
	let kind: Kind;
	let body: string;
	let goalWords: string | null = null;
	let goalId: string | null = null;
	let evidence: string | null = null;
	let decision: Record<string, unknown> | null = null;
	let option: MoosaMessage["option"] = null;

	if (trigger.type === "reflection") {
		const check = await d.findCheck(userId, trigger.checkId);
		if (!check) return { sent: false, reason: "not_found" };
		kind = "pause";
		body = pauseBody(check.site, check.decision, check.keptLine);
		// Left a clothes basket: a cheaper shop near campus for another day.
		if (check.decision === "left" && check.clothes && check.total) {
			try {
				option = await d.loadPauseOption(
					userId,
					opts.at ?? new Date(),
					check.total,
				);
			} catch {
				console.warn("[moosa] no pause option");
			}
			if (option) decision = { option };
		}
	} else if (trigger.type === "purchase") {
		const t = await d.findTransaction(userId, trigger.transactionId);
		if (!t) return { sent: false, reason: "not_found" };
		kind = "purchase";
		body = purchaseBody(t);
		const now = opts.at ?? new Date();
		const nudge = await d.openNudge(
			userId,
			new Date(now.getTime() - LOOP_WINDOW_MS),
		);
		// With the switch off the purchase reaches neither AI service (#141): the
		// nudge stays open and the user gets the plain purchase line.
		if (nudge && (await d.aiOn(userId))) {
			const answers = await d.decide({
				state: {
					goal: nudge.goalWords,
					usualCategory: nudge.usualCategory,
					purchase: { category: t.category, merchant: t.merchantName },
				},
				questions: {
					loop: {
						type: "choice",
						instructions:
							"The user got a nudge earlier toward their goal. Does this new purchase follow that nudge, repeat the usual pattern, or is it unrelated?",
						criteria: {
							followed: "fits the nudge's goal",
							repeated: "the usual pattern happened",
							unrelated: null,
						},
					},
				},
				fallback: loopFallback,
			});
			const { choice, confidence } = answers.loop;
			if (confidence >= LOOP_CONFIDENCE && choice === "followed") {
				await d.setOutcome(nudge.id, "followed");
				const input = {
					goalWords: nudge.goalWords,
					category: t.category,
					merchant: t.merchantName,
				};
				const drafted = await d.ask(PURCHASE_FOLLOW_TASK, input);
				body =
					drafted && guardNudge(drafted.body, input)
						? drafted.body
						: nudge.goalWords
							? `That fits "${nudge.goalWords.slice(0, 100)}".`
							: "Nice choice.";
				goalWords = nudge.goalWords;
				goalId = nudge.goalId;
			} else if (confidence >= LOOP_CONFIDENCE && choice === "repeated") {
				await d.setOutcome(nudge.id, "ignored");
			}
		}
	} else if (trigger.type === "pattern") {
		// A heads-up before the pattern repeats (docs/NOTIFICATIONS.md, push 2).
		// The pattern is the evidence, so no weekday gate; no model sees it.
		const at = opts.at ?? new Date();
		const found = await d.findPattern(userId, trigger.patternId, at);
		if (!found || found.pattern.verdict === "fine")
			return { sent: false, reason: "not_found" };
		const { pattern, goal } = found;
		const text = patternBody(pattern, goal?.words ?? null);
		if (!text) return { sent: false, reason: "blocked" };
		kind = "nudge";
		body = text;
		goalWords = goal?.words ?? null;
		goalId = goal?.id ?? null;
		evidence = `${pattern.matched} of your last ${pattern.of} ${pattern.situation.label}`;
		// `outcome` is what the purchase loop and the push data read.
		decision = { outcome: pattern.category, goalWords };
		try {
			option = await d.loadOption(userId, at, pattern.category, opts.position);
		} catch {
			console.warn("[moosa] no option");
		}
		if (option) decision = { ...decision, option };
	} else {
		const isOpen = trigger.type === "open";
		const at = isOpen ? new Date() : (opts.at ?? new Date());
		const plan = await d.composeNudge(await d.loadNow(userId, at), {
			force: isOpen ? false : !!opts.force,
		});
		if (!plan.send)
			return { sent: false, reason: plan.reason, decision: plan.decision };
		kind = "nudge";
		body = plan.body;
		goalWords = plan.goal?.words ?? null;
		goalId = plan.goal?.id ?? null;
		evidence = plan.evidence;
		decision = plan.decision;
		try {
			option = await d.loadOption(
				userId,
				at,
				plan.decision.outcome,
				opts.position,
			);
		} catch {
			// A nudge without a place is better than no nudge.
			console.warn("[moosa] no option");
		}
		if (option) decision = { ...decision, option };
	}

	body = body.slice(0, 300);
	const row = await d.insertMessage({
		userId,
		kind,
		trigger,
		decision,
		body,
		goalId,
		evidence,
	});
	if (!row) return { sent: false, reason: "duplicate" };
	const message: MoosaMessage = {
		v: 1,
		id: row.id,
		kind,
		body,
		goalWords,
		evidence,
		...(option && { option }),
		createdAt: row.createdAt.toISOString(),
	};
	let seq: number;
	try {
		seq = await d.deliver(userId, JSON.stringify(message));
	} catch {
		console.warn(`[moosa] undelivered ${kind}`);
		return {
			sent: true,
			delivered: false,
			message,
			...(decision && { decision }),
		};
	}
	try {
		await d.setSeq(row.id, seq);
	} catch {
		console.warn("[moosa] seq not saved");
	}
	return {
		sent: true,
		delivered: true,
		message,
		...(decision && { decision }),
	};
}

/** Never logs `opts.position` (#147). */
export function speakLater(
	userId: string,
	trigger: MoosaTrigger,
	pending: (userId: string) => Promise<boolean> = isPendingDeletion,
	run: typeof speak = speak,
	opts: { position?: Position | null } = {},
): void {
	// Nothing new for an account waiting to be deleted (#120).
	void pending(userId)
		.then(
			(skip): Promise<SpeakResult> =>
				skip
					? Promise.resolve({ sent: false, reason: "deletion pending" })
					: run(userId, trigger, { position: opts.position ?? null }),
		)
		.then((r) => {
			if (trigger.type === "open")
				console.info(`[moosa] open ${r.sent ? "sent" : r.reason}`);
		})
		.catch((e) =>
			console.warn("[moosa] failed", e instanceof Error ? e.name : "error"),
		);
}

export async function announceRecentPurchases(
	userId: string,
	now: Date = new Date(),
): Promise<void> {
	try {
		const since = new Date(now.getTime() - JUST_NOW_MS).toISOString();
		const rows = await db
			.select({ id: transactions.id })
			.from(transactions)
			.innerJoin(
				transactionFlags,
				sql`${transactionFlags.transactionId} = ${transactions.id}`,
			)
			.where(
				sql`${transactions.userId} = ${userId} and ${transactions.source} = 'bank' and ${transactionFlags.dateOnly} = false and ${transactions.occurredAt} >= ${since} and ${transactions.occurredAt} <= ${now.toISOString()} and not exists (select 1 from ${moosaMessages} where ${moosaMessages.kind} = 'purchase' and ${moosaMessages.trigger}->>'transactionId' = ${transactions.id}::text)`,
			)
			.orderBy(desc(transactions.occurredAt))
			.limit(MAX_PURCHASE_MESSAGES_PER_SYNC);
		for (const r of rows)
			await speak(userId, { type: "purchase", transactionId: r.id });
	} catch (e) {
		console.warn("[moosa] failed", e instanceof Error ? e.name : "error");
	}
}
