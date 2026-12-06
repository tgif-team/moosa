import { createHash } from "node:crypto";
import {
	and,
	budgets,
	counterpartyLabels,
	db,
	eq,
	moneyIn,
	paymentGroups,
	paymentPurposes,
	paymentSplits,
	sql,
	transactionFlags,
	transactions,
} from "@moosa/db";
import {
	CHECKIN_FEEL_LABELS,
	type CreateGoal,
	categoryLabel,
	categoryWords,
	createGoalSchema,
	type Goal,
	IN_CATEGORIES,
	incomeLabel,
	type MoosaAction,
	type MoosaCard,
	OUT_CATEGORIES,
	type PatternVerdict,
	type PaymentSide,
	PURCHASE_CONTEXT_LABELS,
	type PurchaseContextKind,
} from "@moosa/shared";
import { isBusiness, keyOf, looksLikePerson } from "../categorise/names";
import { categoriseStored } from "../categorise/resolve";
import { getCheckin, removeCheckin, saveCheckin } from "../checkin";
import { addGoal, MAX_GOALS, removeGoal, updateGoal } from "../goals";
import { shopName } from "../habits/claims";
import { localDay, toInstant } from "../import/values";
import { formatMoney } from "../money";
import { setBudget } from "../money/budget";
import { type PurposeInput, purposeOf, setPurpose } from "../money/payments";
import { addSplit, removeSplit, splitsOf } from "../money/splits";
import {
	allPurchases,
	hiddenKeys,
	removeLabel,
	setLabel,
} from "../money/store";
import { patternService } from "../patterns/default";
import { dbPatternStore } from "../patterns/store";
import { getUserGoals } from "../pause/goals";
import { CHAT_CONTEXT_CLOSED_MESSAGE } from "../purchase-context/rules";
import {
	deletePurchaseContext,
	restorePurchaseContext,
	savePurchaseContext,
} from "../purchase-context/service";
import { dayAfterAnswer } from "../review/after-answer";
import { reviewDateError, todayIn } from "../review/dates";
import { daysBetween } from "../score/util";
import { ASK_ONLY_GOAL, goalCards, goalLine } from "./act";
import { applyMore, stateOfMore } from "./actions-more";
import {
	dayLabel,
	loadPurchasesByIds,
	type PurchaseRow,
	purchaseTitle,
} from "./purchases";

export const ACT_FAILED = "That didn't go through. Try again.";
export const PURCHASE_GONE = "I can't find that purchase any more.";
export const GOAL_GONE = "I can't find that goal any more.";
export const PATTERN_GONE = "I can't find that pattern any more.";
export const GOALS_FULL = "You already have three goals. Remove one first.";

const ADD_BACK_DAYS = 92;
const FRIEND = "a friend";

export type Applied = {
	ok: boolean;
	body: string;
	undo: MoosaAction | null;
	followUps?: MoosaCard[];
};

type Context = { kind: PurchaseContextKind | null; note: string | null };

export type ActionDeps = {
	saveContext: typeof savePurchaseContext;
	deleteContext: typeof deletePurchaseContext;
	restoreContext: typeof restorePurchaseContext;
	context: (userId: string, transactionId: string) => Promise<Context | null>;
	dayAfter: typeof dayAfterAnswer;
	now: () => Date;
	goals: (userId: string) => Promise<Goal[]>;
	addGoal: typeof addGoal;
	updateGoal: typeof updateGoal;
	removeGoal: typeof removeGoal;
	verdict: (
		userId: string,
		id: string,
		verdict: "yes" | "tweak" | "fine",
	) => Promise<{ draft: CreateGoal | null; what?: string } | null>;
	patterns: (
		userId: string,
	) => Promise<{ id: string; verdict: PatternVerdict }[]>;
	setVerdict: (
		userId: string,
		id: string,
		verdict: PatternVerdict,
	) => Promise<unknown>;
	clearVerdict: (userId: string, id: string) => Promise<boolean>;
};

function withDefaults(deps: Partial<ActionDeps>): ActionDeps {
	return {
		saveContext: savePurchaseContext,
		deleteContext: deletePurchaseContext,
		restoreContext: restorePurchaseContext,
		context: async (userId, transactionId) =>
			(await db.query.purchaseContext.findFirst({
				columns: { kind: true, note: true },
				where: (c, { and, eq }) =>
					and(eq(c.userId, userId), eq(c.transactionId, transactionId)),
			})) ?? null,
		dayAfter: dayAfterAnswer,
		now: () => new Date(),
		goals: getUserGoals,
		addGoal,
		updateGoal,
		removeGoal,
		verdict: async (u, id, v) => {
			const r =
				v === "fine"
					? { ...(await patternService.verdict(u, id, v)), draft: null }
					: await patternService.draft(u, id);
			if (!r?.pattern) return null;
			// #197: the line names the pattern from its data, not the card title.
			const { category, situation } = r.pattern;
			return {
				draft: r.draft,
				what: `${categoryWords(category)} on ${situation.label}`,
			};
		},
		patterns: dbPatternStore.list,
		setVerdict: dbPatternStore.setVerdict,
		clearVerdict: patternService.clearVerdict,
		...deps,
	};
}

const fail = (body: string): Applied => ({ ok: false, body, undo: null });

const capital = (s: string) => `${s.charAt(0).toUpperCase()}${s.slice(1)}`;

const personLike = (r: { merchantName: string | null; merchantRaw: string }) =>
	looksLikePerson(r.merchantName ?? r.merchantRaw) && !isBusiness(r);

const sorted = (v: unknown): unknown =>
	Array.isArray(v)
		? v.map(sorted)
		: v !== null && typeof v === "object"
			? Object.fromEntries(
					Object.keys(v)
						.sort()
						.map((k) => [k, sorted((v as Record<string, unknown>)[k])]),
				)
			: v;

export function stampOf(state: unknown): string {
	return createHash("sha256")
		.update(JSON.stringify(sorted(state) ?? null))
		.digest("hex")
		.slice(0, 32);
}

async function withScore(
	d: ActionDeps,
	userId: string,
	date: string,
	body: string,
): Promise<string> {
	const now = d.now();
	const today = todayIn(now);
	if (date >= today) return body;
	try {
		const after = await d.dayAfter(userId, date, now);
		if (after.score !== null && after.score !== undefined)
			return `${body} ${capital(dayLabel(date, today))}'s score is now ${after.score}.`;
	} catch {}
	return body;
}

async function purchaseRow(
	userId: string,
	id: string,
): Promise<PurchaseRow | null> {
	const [row] = await loadPurchasesByIds(userId, [id]);
	if (!row) return null;
	const { source } = row as PurchaseRow & { source: string };
	return source !== "bank" && source !== "import" && personLike(row)
		? { ...row, merchantName: FRIEND, merchantRaw: FRIEND }
		: row;
}

export async function paymentTitle(
	userId: string,
	side: PaymentSide,
	id: string,
	today: string,
): Promise<string | null> {
	if (side === "in") {
		const [row] = await db
			.select({ id: moneyIn.id })
			.from(moneyIn)
			.where(and(eq(moneyIn.id, id), eq(moneyIn.userId, userId)));
		return row ? "Money in" : null;
	}
	const row = await purchaseRow(userId, id);
	return row && purchaseTitle(row, today);
}

async function namesOf(userId: string, transactionId: string) {
	const [row] = await db
		.select({
			merchantName: transactions.merchantName,
			merchantRaw: transactions.merchantRaw,
			category: transactions.category,
			source: transactions.source,
		})
		.from(transactions)
		.where(
			and(eq(transactions.id, transactionId), eq(transactions.userId, userId)),
		);
	return row ?? null;
}

export function shopRow(row: {
	merchantName: string | null;
	merchantRaw: string;
	category: string | null;
	source?: string;
}): boolean {
	return (
		isBusiness(row) ||
		!looksLikePerson(row.merchantName ?? row.merchantRaw) ||
		(row.source !== "manual" &&
			row.category !== null &&
			row.category !== "transfer")
	);
}

export async function shopLike(
	userId: string,
	transactionId: string,
): Promise<boolean> {
	const row = await namesOf(userId, transactionId);
	if (!row || (await hiddenKeys(userId)).has(keyOf(row))) return false;
	return shopRow(row);
}

async function exampleKey(
	userId: string,
	like: { side: PaymentSide; id: string },
): Promise<string | null> {
	if (like.side === "out") {
		const row = await namesOf(userId, like.id);
		return row && keyOf(row);
	}
	const [row] = await db
		.select({ key: moneyIn.payerKey })
		.from(moneyIn)
		.where(and(eq(moneyIn.id, like.id), eq(moneyIn.userId, userId)));
	return row?.key ?? null;
}

async function labelState(userId: string, key: string, side: PaymentSide) {
	const [row] = await db
		.select({
			category: counterpartyLabels.category,
			note: counterpartyLabels.note,
			shop: counterpartyLabels.shop,
			goalId: counterpartyLabels.goalId,
		})
		.from(counterpartyLabels)
		.where(
			and(
				eq(counterpartyLabels.userId, userId),
				eq(counterpartyLabels.key, key),
				eq(counterpartyLabels.direction, side),
			),
		);
	return row ?? null;
}

async function splitRow(userId: string, splitId: string) {
	const [row] = await db
		.select({
			transactionId: paymentSplits.transactionId,
			moneyInId: paymentSplits.moneyInId,
			amount: paymentSplits.amount,
			currency: paymentSplits.currency,
		})
		.from(paymentSplits)
		.where(
			and(eq(paymentSplits.id, splitId), eq(paymentSplits.userId, userId)),
		);
	return row ?? null;
}

async function groupName(
	userId: string,
	groupId: string,
): Promise<string | null> {
	const [row] = await db
		.select({ name: paymentGroups.name })
		.from(paymentGroups)
		.where(
			and(eq(paymentGroups.id, groupId), eq(paymentGroups.userId, userId)),
		);
	return row?.name ?? null;
}

async function purchaseState(userId: string, id: string) {
	const [row] = await db
		.select({
			amount: transactions.amount,
			currency: transactions.currency,
			merchantName: transactions.merchantName,
			category: transactions.category,
			occurredAt: transactions.occurredAt,
		})
		.from(transactions)
		.where(and(eq(transactions.id, id), eq(transactions.userId, userId)));
	if (!row) return null;
	const { occurredAt, ...rest } = row;
	return { ...rest, day: localDay(occurredAt) };
}

async function budgetOf(userId: string) {
	const [row] = await db
		.select({ amount: budgets.amount, currency: budgets.currency })
		.from(budgets)
		.where(eq(budgets.userId, userId));
	return row ?? null;
}

const goalIn = (goals: Goal[], id: string) =>
	goals.find((g) => g.id === id) ?? null;

export async function stateOf(
	userId: string,
	action: MoosaAction,
	deps: Partial<ActionDeps> = {},
): Promise<unknown> {
	const d = withDefaults(deps);
	switch (action.type) {
		case "purchase_context":
			return d.context(userId, action.transactionId);
		case "goal_add":
			return action.id ? goalIn(await d.goals(userId), action.id) : null;
		case "goal_update":
		case "goal_remove":
			return goalIn(await d.goals(userId), action.goalId);
		case "pattern_answer":
			return (
				(await d.patterns(userId)).find((p) => p.id === action.patternId)
					?.verdict ?? null
			);
		case "payment_set":
			return purposeOf(userId, action.side, action.id);
		case "rule_set": {
			const key = await exampleKey(userId, action.like);
			return key ? labelState(userId, key, action.like.side) : null;
		}
		case "split":
			return (await splitsOf(userId, action.transactionId)).sort((a, b) =>
				a.id.localeCompare(b.id),
			);
		case "split_remove":
			return splitRow(userId, action.splitId);
		case "group_set":
			return groupName(userId, action.groupId);
		case "checkin_set": {
			const c = await getCheckin(userId, action.date);
			return c && { feel: c.feel, tags: c.tags, hasNote: c.note !== null };
		}
		case "purchase_add":
			return action.id ? purchaseState(userId, action.id) : null;
		case "purchase_remove":
			return purchaseState(userId, action.transactionId);
		case "budget_set":
			return budgetOf(userId);
		default:
			return stateOfMore(userId, action);
	}
}

function purposeBody(
	out: boolean,
	title: string,
	input: PurposeInput,
	group: string | null,
): string {
	if (!out && input.category)
		return `Done. That money in is saved as ${incomeLabel(input.category)}.`;
	const given = [input.category, input.note, input.group].filter(
		(v) => v !== undefined,
	);
	if (!given.length)
		return input.noSplit ? "Done. I won't offer that one again." : "Done.";
	if (given.every((v) => v === null))
		return `Done. ${title} is back to how it was.`;
	const said = [
		input.category ? `${title}: ${categoryLabel(input.category)}.` : null,
		input.group && group ? `${title} is filed under ${group}.` : null,
	].filter((s) => s !== null);
	return said.length ? `Done. ${said.join(" ")}` : "Done.";
}

async function othersAtShop(
	userId: string,
	row: PurchaseRow,
	id: string,
	category: string,
): Promise<MoosaCard[] | null> {
	const name = shopName({ ...row, category });
	const all = await allPurchases(userId);
	const self = all.find((r) => r.id === id);
	if (!name || !self) return null;
	const n = all.filter(
		(r) => r.id !== id && keyOf(r) === keyOf(self) && r.category !== category,
	).length;
	if (n < 2) return null;
	return [
		{
			body: "Do the same for the others?",
			title: `Everything at ${name}`,
			detail: `${n} other purchases become ${categoryLabel(category)}, and new ones too.`,
			confirm: "Apply",
			action: {
				type: "rule_set",
				like: { side: "out", id },
				category,
				note: null,
			},
		},
	];
}

const SPLIT_REFUSED = {
	not_found: PURCHASE_GONE,
	already: "That one is already counted at your part.",
	too_much: "That is more than the purchase.",
	currency: ACT_FAILED,
	bad: ACT_FAILED,
};

export async function applyAction(
	userId: string,
	action: MoosaAction,
	words: { title: string; detail: string | null } | null,
	deps: Partial<ActionDeps> = {},
): Promise<Applied> {
	const d = withDefaults(deps);
	const today = todayIn(d.now());
	switch (action.type) {
		case "purchase_context": {
			const was = await d.context(userId, action.transactionId);
			const undo: MoosaAction = {
				type: "purchase_context",
				transactionId: action.transactionId,
				kind: was?.kind ?? null,
				note: was?.note ?? null,
			};
			if (action.kind === null) {
				const note = action.note?.trim();
				const removed = note
					? await d.restoreContext(userId, action.transactionId, note)
					: await d.deleteContext(userId, action.transactionId);
				if (!removed.ok)
					return fail(
						removed.status === 400
							? CHAT_CONTEXT_CLOSED_MESSAGE
							: PURCHASE_GONE,
					);
				return {
					ok: true,
					body: await withScore(
						d,
						userId,
						removed.date,
						"Done. That answer is gone.",
					),
					undo,
				};
			}
			const saved = await d.saveContext(
				userId,
				action.transactionId,
				{ kind: action.kind, note: action.note },
				"chat",
			);
			if (!saved.ok)
				return fail(
					saved.status === 400 ? CHAT_CONTEXT_CLOSED_MESSAGE : PURCHASE_GONE,
				);
			const said = words ?? {
				title: await paymentTitle(userId, "out", action.transactionId, today),
				detail: PURCHASE_CONTEXT_LABELS[action.kind],
			};
			return {
				ok: true,
				body: await withScore(
					d,
					userId,
					saved.date,
					`Saved. ${said.title}: ${said.detail}.`,
				),
				undo,
			};
		}
		case "goal_add": {
			if ((await d.goals(userId)).length >= MAX_GOALS) return fail(GOALS_FULL);
			const added = await d.addGoal(userId, action.goal, action.id);
			return {
				ok: true,
				body: `Done. “${goalLine(action.goal)}” is one of your goals now.`,
				undo: { type: "goal_remove", goalId: added.id },
			};
		}
		case "goal_update": {
			const old = goalIn(await d.goals(userId), action.goalId);
			const updated = await d.updateGoal(userId, action.goalId, action.goal);
			if (!updated) return fail(GOAL_GONE);
			return {
				ok: true,
				body: `Done. Your goal now reads: ${goalLine(action.goal)}.`,
				undo: old && {
					type: "goal_update",
					goalId: action.goalId,
					goal: createGoalSchema.parse(old),
				},
			};
		}
		case "goal_remove": {
			const all = await d.goals(userId);
			if (all.length <= 1) return fail(ASK_ONLY_GOAL);
			const goal = goalIn(all, action.goalId);
			if (!goal || !(await d.removeGoal(userId, action.goalId)))
				return fail(GOAL_GONE);
			return {
				ok: true,
				body: `Removed “${goalLine(goal)}”.`,
				undo: {
					type: "goal_add",
					id: goal.id,
					goal: createGoalSchema.parse(goal),
				},
			};
		}
		case "pattern_answer": {
			const back =
				action.restore === true ||
				action.verdict === "fine" ||
				action.verdict === "none";
			const was = back
				? ((await d.patterns(userId)).find((r) => r.id === action.patternId)
						?.verdict ?? "none")
				: null;
			const undo: MoosaAction | null =
				was && was !== "not_me"
					? {
							type: "pattern_answer",
							patternId: action.patternId,
							verdict: was,
							restore: true,
						}
					: null;
			if (action.restore || action.verdict === "none") {
				const done = action.restore
					? (await d.setVerdict(userId, action.patternId, action.verdict)) !=
						null
					: await d.clearVerdict(userId, action.patternId);
				if (!done) return fail(PATTERN_GONE);
				return { ok: true, body: "Done. I've taken that answer back.", undo };
			}
			const answered = await d.verdict(
				userId,
				action.patternId,
				action.verdict,
			);
			if (!answered) return fail(PATTERN_GONE);
			if (action.verdict === "fine" || !answered.draft)
				return {
					ok: true,
					body: `Got it. I won't bring up ${answered.what ?? "this one"} again.${action.verdict === "fine" ? " It now counts as a treat on purpose in your score, up to any limit you've set for it." : ""}`,
					undo,
				};
			const offered = goalCards([answered.draft], await d.goals(userId));
			if ("line" in offered)
				return { ok: true, body: `Noted. ${offered.line}`, undo: null };
			return {
				ok: true,
				body: "Noted.",
				undo: null,
				followUps: offered.cards,
			};
		}
		case "payment_set": {
			const { type: _type, side, id, ...input } = action;
			const out = side === "out";
			const row = out ? await purchaseRow(userId, id) : null;
			if (out && !row) return fail(PURCHASE_GONE);
			const shop =
				out && input.category != null && (await shopLike(userId, id));
			const set = await setPurpose(userId, side, id, input);
			if (!set.ok)
				return fail(set.reason === "not_found" ? PURCHASE_GONE : ACT_FAILED);
			await categoriseStored(userId);
			const was = set.before;
			const undo: MoosaAction = {
				type: "payment_set",
				side,
				id,
				...(input.category !== undefined && {
					category: was?.category ?? null,
				}),
				...(input.note !== undefined && { note: was?.note ?? null }),
				...(input.group !== undefined && { group: was?.group ?? null }),
				...(input.noSplit !== undefined && {
					noSplit: was?.noSplit ?? false,
				}),
			};
			const body = purposeBody(
				out,
				row ? purchaseTitle(row, today) : "Money in",
				input,
				set.after?.group ?? null,
			);
			if (!row) return { ok: true, body, undo };
			const followUps =
				shop && input.category
					? await othersAtShop(userId, row, id, input.category)
					: null;
			return {
				ok: true,
				body: await withScore(d, userId, localDay(row.occurredAt), body),
				undo,
				...(followUps && { followUps }),
			};
		}
		case "rule_set": {
			const { side, id } = action.like;
			const key = await exampleKey(userId, action.like);
			if (!key) return fail(PURCHASE_GONE);
			if (
				action.category !== null &&
				action.category !== "" &&
				!(side === "out" ? OUT_CATEGORIES : IN_CATEGORIES).includes(
					action.category,
				)
			)
				return fail(ACT_FAILED);
			const shop = side === "out" && (await shopLike(userId, id));
			const was = await labelState(userId, key, side);
			const undo: MoosaAction = {
				type: "rule_set",
				like: action.like,
				category: was ? (was.category ?? "") : null,
				note: was?.note ?? null,
				goalId: was?.goalId ?? null,
			};
			if (action.category === null) {
				await removeLabel(userId, key, side);
				await categoriseStored(userId);
				return { ok: true, body: "Done. That answer is gone.", undo };
			}
			if (action.category === "" && was?.category) {
				await removeLabel(userId, key, side);
				await categoriseStored(userId);
			}
			const goalId =
				action.goalId &&
				(await d.goals(userId)).some((g) => g.id === action.goalId)
					? action.goalId
					: null;
			const n = await setLabel(userId, key, {
				direction: side,
				category: action.category,
				note: action.note,
				goalId,
				shop,
			});
			return {
				ok: true,
				body:
					action.category === "" ||
					(action.note !== null && action.category === was?.category)
						? "Done. I'll remember that."
						: `Done. ${n} ${n === 1 ? "payment" : "payments"} changed, and new ones will follow.`,
				undo,
			};
		}
		case "split": {
			const row = await purchaseRow(userId, action.transactionId);
			if (!row) return fail(PURCHASE_GONE);
			const added = await addSplit(userId, action);
			if (!added.ok) return fail(SPLIT_REFUSED[added.reason]);
			const after = await purchaseRow(userId, action.transactionId);
			const yours = formatMoney(Number(after?.amount ?? 0), row.currency);
			return {
				ok: true,
				body: await withScore(
					d,
					userId,
					localDay(row.occurredAt),
					`Done. ${purchaseTitle(row, today)} counts as ${yours} now.`,
				),
				undo: { type: "split_remove", splitId: added.splitId },
			};
		}
		case "split_remove": {
			const removed = await removeSplit(userId, action.splitId);
			if (!removed.ok) return fail("That split is already gone.");
			const { transactionId, moneyInId, amount } = removed.split;
			const undo: MoosaAction = {
				type: "split",
				transactionId,
				moneyInId,
				amount: moneyInId ? null : amount,
			};
			const row = await purchaseRow(userId, transactionId);
			if (!row) return { ok: true, body: "Done.", undo };
			return {
				ok: true,
				body: await withScore(
					d,
					userId,
					localDay(row.occurredAt),
					`Done. ${purchaseTitle(row, today)} counts in full again.`,
				),
				undo,
			};
		}
		case "group_set": {
			const name = action.name.trim();
			const was = await groupName(userId, action.groupId);
			if (was === null || !name) return fail(ACT_FAILED);
			const [clash] = await db
				.select({ id: paymentGroups.id })
				.from(paymentGroups)
				.where(
					and(
						eq(paymentGroups.userId, userId),
						sql`lower(${paymentGroups.name}) = lower(${name})`,
						sql`${paymentGroups.id} <> ${action.groupId}`,
					),
				);
			if (clash) return fail("You already have a group with that name.");
			await db
				.update(paymentGroups)
				.set({ name })
				.where(
					and(
						eq(paymentGroups.id, action.groupId),
						eq(paymentGroups.userId, userId),
					),
				);
			return {
				ok: true,
				body: `Done. It's called ${name} now.`,
				undo: { type: "group_set", groupId: action.groupId, name: was },
			};
		}
		case "checkin_set": {
			if (reviewDateError(action.date, d.now())) return fail(ACT_FAILED);
			const was = await getCheckin(userId, action.date);
			const undo: MoosaAction = {
				type: "checkin_set",
				date: action.date,
				feel: was?.feel ?? null,
				tags: was?.tags ?? [],
			};
			if (action.feel === null) {
				if (was?.note)
					return fail(
						"You've added words to that check-in since. Change it on Today.",
					);
				await removeCheckin(userId, action.date);
				return { ok: true, body: "Done. That check-in is gone.", undo };
			}
			await saveCheckin(userId, action.date, {
				feel: action.feel,
				tags: action.tags,
			});
			return {
				ok: true,
				body: `Done. ${capital(dayLabel(action.date, today))} is saved as ${CHECKIN_FEEL_LABELS[action.feel]}.`,
				undo,
			};
		}
		case "purchase_add": {
			if (
				action.date > today ||
				daysBetween(action.date, today) > ADD_BACK_DAYS ||
				(action.category !== null && !OUT_CATEGORIES.includes(action.category))
			)
				return fail(ACT_FAILED);
			const { category } = action;
			const id = await db.transaction(async (tx) => {
				const [row] = await tx
					.insert(transactions)
					.values({
						id: action.id,
						userId,
						amount: action.amount.amount,
						currency: action.amount.currency,
						merchantRaw: action.merchant,
						merchantName: action.merchant,
						category,
						occurredAt: toInstant(action.date, "12:00"),
						source: "manual",
					})
					.onConflictDoNothing()
					.returning({ id: transactions.id });
				if (!row) return null;
				await tx
					.insert(transactionFlags)
					.values({ transactionId: row.id, dateOnly: true });
				if (category)
					await tx
						.insert(paymentPurposes)
						.values({ userId, transactionId: row.id, category });
				return row.id;
			});
			if (!id) return fail(ACT_FAILED);
			return {
				ok: true,
				body: `Added. ${await paymentTitle(userId, "out", id, today)}.`,
				undo: { type: "purchase_remove", transactionId: id },
			};
		}
		case "purchase_remove": {
			const mine = and(
				eq(transactions.id, action.transactionId),
				eq(transactions.userId, userId),
			);
			const [row] = await db
				.select({
					amount: transactions.amount,
					currency: transactions.currency,
					merchantName: transactions.merchantName,
					merchantRaw: transactions.merchantRaw,
					category: transactions.category,
					occurredAt: transactions.occurredAt,
				})
				.from(transactions)
				.where(and(mine, eq(transactions.source, "manual")));
			if (!row) return fail(PURCHASE_GONE);
			const splits = await splitsOf(userId, action.transactionId);
			for (const s of splits) await removeSplit(userId, s.id);
			const [title, context, purpose] = await Promise.all([
				paymentTitle(userId, "out", action.transactionId, today),
				d.context(userId, action.transactionId),
				purposeOf(userId, "out", action.transactionId),
			]);
			const [gone] = await db
				.delete(transactions)
				.where(mine)
				.returning({ id: transactions.id });
			if (!gone) return fail(PURCHASE_GONE);
			const lost =
				context !== null ||
				purpose?.note ||
				purpose?.group ||
				splits.length > 0;
			return {
				ok: true,
				body: `Removed ${title}.${lost ? " Its answers went with it." : ""}`,
				undo: {
					type: "purchase_add",
					id: action.transactionId,
					amount: { amount: row.amount, currency: row.currency },
					merchant: personLike(row)
						? FRIEND
						: (row.merchantName ?? row.merchantRaw),
					category: row.category,
					date: localDay(row.occurredAt),
				},
			};
		}
		case "budget_set": {
			const was = await budgetOf(userId);
			await setBudget(userId, action.amount, action.currency, d.now());
			return {
				ok: true,
				body:
					action.amount === null
						? "Done. Your budget is back to Moosa's figure."
						: `Done. Your budget is ${formatMoney(action.amount, action.currency)} a month.`,
				undo: {
					type: "budget_set",
					amount: was ? Number(was.amount) : null,
					currency: was?.currency ?? action.currency,
				},
			};
		}
		default:
			return applyMore(userId, action, d.now());
	}
}
