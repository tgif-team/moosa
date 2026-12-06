// Incomes and the user's answers about people (#199). Names stay in the
// database and on the phone: nothing here sends one to an AI.
import {
	and,
	counterpartyLabels,
	db,
	eq,
	inArray,
	isNull,
	moneyIn,
	paymentPurposes,
	sql,
	transactions,
} from "@moosa/db";
import {
	ASK_MAX,
	type CategoryGuess,
	type CounterpartyAsk,
	type CounterpartyLabel,
	type CounterpartyOf,
	type Direction,
	type MoneyInItem,
} from "@moosa/shared";
import type { BankIncome } from "../bank/map";
import { guessFor, savingGuess } from "../categorise/guess";
import { isBusiness, keyOf, looksLikePerson } from "../categorise/names";
import { history } from "../import/history";
import { localDay } from "../import/values";
import { ownCategoryIds, restoreOrigins, saveOrigins } from "./origins";
import { detectStreams } from "./recurring";

export const SNOOZE_DAYS = 3;
/** #265: the deck asks about anything unanswered from the last 90 days. */
export const ASK_DAYS = 90;
const DAY_MS = 86_400_000;

type LabelRow = typeof counterpartyLabels.$inferSelect;
type Labels = Map<string, LabelRow>;

const labelId = (key: string, direction: Direction) => `${direction}|${key}`;

const unsaid = (category: string | null) =>
	category === null || category === "transfer";

export { keyOf, looksLikePerson } from "../categorise/names";

export function maskPeople<
	T extends {
		source: string;
		category: string | null;
		merchantName: string | null;
		merchantRaw: string;
		id?: string;
	},
>(
	rows: T[],
	hidden: ReadonlyMap<string, string | null>,
	own?: ReadonlyMap<string, string>,
): T[] {
	return rows.map((r) => {
		if (r.source !== "bank" && r.source !== "import") return r;
		const key = keyOf(r);
		const answered = hidden.has(key);
		const name = r.merchantName ?? r.merchantRaw;
		if (isBusiness(r, answered)) return r;
		if (
			!answered &&
			r.category !== "transfer" &&
			!(r.category === null && looksLikePerson(name))
		)
			return r;
		const note = (r.id && own?.get(r.id)) || hidden.get(key);
		const alias = note
			? note
			: looksLikePerson(name)
				? "a friend"
				: "Bank transfer";
		return { ...r, merchantName: alias, merchantRaw: alias };
	});
}

export async function labelsOf(userId: string): Promise<Labels> {
	const rows = await db.query.counterpartyLabels.findMany({
		where: (l, { eq }) => eq(l.userId, userId),
	});
	return new Map(rows.map((r) => [labelId(r.key, r.direction), r]));
}

const answered = (
	l: LabelRow | undefined,
): l is LabelRow & { category: string } => Boolean(l?.category);

/** Saves a bank account's incomes; ones already stored stay as they are. */
export async function storeIncomes(
	userId: string,
	accountId: string,
	incomes: BankIncome[],
): Promise<number> {
	if (!incomes.length) return 0;
	const labels = await labelsOf(userId);
	const rows = await db
		.insert(moneyIn)
		.values(
			incomes.map((i) => {
				const label = labels.get(labelId(i.payerKey, "in"));
				return {
					userId,
					accountId,
					refHash: i.refHash,
					amount: i.amount,
					currency: i.currency,
					payerName: i.payerName,
					payerKey: i.payerKey,
					category: answered(label) ? label.category : i.category,
					occurredAt: i.occurredAt,
					balanceAfter: i.balanceAfter,
				};
			}),
		)
		.onConflictDoNothing()
		.returning({ id: moneyIn.id });
	return rows.length;
}

const purchaseColumns = {
	id: transactions.id,
	merchantName: transactions.merchantName,
	merchantRaw: transactions.merchantRaw,
	category: transactions.category,
	amount: transactions.amount,
	currency: transactions.currency,
	occurredAt: transactions.occurredAt,
};

export const bankPurchases = (userId: string) =>
	db
		.select(purchaseColumns)
		.from(transactions)
		.where(
			and(eq(transactions.userId, userId), eq(transactions.source, "bank")),
		);

export const allPurchases = (userId: string) =>
	db
		.select(purchaseColumns)
		.from(transactions)
		.where(eq(transactions.userId, userId));

/**
 * Gives every purchase and income with an answered key that answer's
 * category. Returns how many rows changed.
 */
export async function applyLabels(userId: string): Promise<number> {
	const labels = await labelsOf(userId);
	const out = [...labels.values()].filter(
		(l) => l.direction === "out" && answered(l),
	);
	let changed = 0;
	if (out.length) {
		const byKey = new Map(out.map((l) => [l.key, l.category as string]));
		const own = await ownCategoryIds(userId, "out");
		const moving: { id: string; category: string | null }[] = [];
		const moves = new Map<string, string[]>();
		for (const row of await allPurchases(userId)) {
			const category = byKey.get(keyOf(row));
			if (!category || row.category === category || own.has(row.id)) continue;
			moving.push(row);
			moves.set(category, [...(moves.get(category) ?? []), row.id]);
		}
		await saveOrigins(userId, "out", moving);
		for (const [category, ids] of moves) {
			await db
				.update(transactions)
				.set({ category })
				.where(inArray(transactions.id, ids));
			changed += ids.length;
		}
	}
	const ownIn = await ownCategoryIds(userId, "in");
	for (const l of labels.values()) {
		if (l.direction !== "in" || !answered(l)) continue;
		const rows = (
			await db
				.select({ id: moneyIn.id, category: moneyIn.category })
				.from(moneyIn)
				.where(
					and(
						eq(moneyIn.userId, userId),
						eq(moneyIn.payerKey, l.key),
						sql`${moneyIn.category} is distinct from ${l.category}`,
					),
				)
		).filter((r) => !ownIn.has(r.id));
		if (!rows.length) continue;
		await saveOrigins(userId, "in", rows);
		await db
			.update(moneyIn)
			.set({ category: l.category })
			.where(
				inArray(
					moneyIn.id,
					rows.map((r) => r.id),
				),
			);
		changed += rows.length;
	}
	return changed + (await assumeRegular(userId));
}

/**
 * A regular payer the user hasn't answered about gets Moosa's guess (pay
 * from a company is salary), so it isn't asked and counts in the budget.
 * The user's answer always wins: labels are applied before this.
 */
export async function assumeRegular(userId: string): Promise<number> {
	const rows = await db.query.moneyIn.findMany({
		where: (m, { eq }) => eq(m.userId, userId),
	});
	let changed = 0;
	for (const s of detectStreams(rows)) {
		if (!s.assumed || !s.kind) continue;
		const done = await db
			.update(moneyIn)
			.set({ category: s.kind })
			.where(and(inArray(moneyIn.id, s.ids), isNull(moneyIn.category)))
			.returning({ id: moneyIn.id });
		changed += done.length;
	}
	return changed;
}

/** Saves the user's answer for one person and applies it everywhere. */
export async function setLabel(
	userId: string,
	key: string,
	label: CounterpartyLabel & { shop?: boolean },
	now = new Date(),
): Promise<number> {
	if (label.category) await keepOrigins(userId, key, label.direction);
	const values = {
		// #235: "" keeps the user's words without an answer (nothing filed).
		category: label.category || null,
		note: label.note?.trim() || null,
		goalId: label.category ? (label.goalId ?? null) : null,
		shop: label.shop,
		snoozedUntil: null,
		updatedAt: now,
	};
	await db
		.insert(counterpartyLabels)
		.values({ userId, key, direction: label.direction, ...values })
		.onConflictDoUpdate({
			target: [
				counterpartyLabels.userId,
				counterpartyLabels.key,
				counterpartyLabels.direction,
			],
			set: values,
		});
	return applyLabels(userId);
}

async function keepOrigins(userId: string, key: string, direction: Direction) {
	const [labels, own] = await Promise.all([
		labelsOf(userId),
		ownCategoryIds(userId, direction),
	]);
	const previous = labels.get(labelId(key, direction))?.category;
	const rows: { id: string; category: string | null }[] =
		direction === "out"
			? (await allPurchases(userId)).filter((r) => keyOf(r) === key)
			: await db
					.select({ id: moneyIn.id, category: moneyIn.category })
					.from(moneyIn)
					.where(and(eq(moneyIn.userId, userId), eq(moneyIn.payerKey, key)));
	await saveOrigins(
		userId,
		direction,
		rows
			.filter((r) => !own.has(r.id))
			.map((r) => ({
				id: r.id,
				category: previous && r.category === previous ? null : r.category,
			})),
	);
}

/** Forgets an answer. */
export async function removeLabel(
	userId: string,
	key: string,
	direction: Direction,
): Promise<boolean> {
	const [gone] = await db
		.delete(counterpartyLabels)
		.where(
			and(
				eq(counterpartyLabels.userId, userId),
				eq(counterpartyLabels.key, key),
				eq(counterpartyLabels.direction, direction),
			),
		)
		.returning();
	if (!gone && direction === "in") {
		// "Not right" on a payer Moosa guessed: keep it out of the budget and
		// stop guessing, without asking again.
		await setLabel(userId, key, {
			direction,
			category: "other_income",
			note: null,
		});
		return true;
	}
	if (!gone?.category) return Boolean(gone);
	const own = await ownCategoryIds(userId, direction);
	const rows: { id: string }[] =
		direction === "out"
			? (await allPurchases(userId)).filter(
					(r) => keyOf(r) === key && r.category === gone.category,
				)
			: await db
					.select({ id: moneyIn.id })
					.from(moneyIn)
					.where(
						and(
							eq(moneyIn.userId, userId),
							eq(moneyIn.payerKey, key),
							eq(moneyIn.category, gone.category),
						),
					);
	await restoreOrigins(
		userId,
		direction,
		rows.map((r) => r.id).filter((id) => !own.has(id)),
	);
	return true;
}

/** "Not now": the person is not asked about again for a few days. */
export async function snooze(
	userId: string,
	key: string,
	direction: Direction,
	now = new Date(),
) {
	const snoozedUntil = new Date(now.getTime() + SNOOZE_DAYS * DAY_MS);
	await db
		.insert(counterpartyLabels)
		.values({ userId, key, direction, snoozedUntil, updatedAt: now })
		.onConflictDoUpdate({
			target: [
				counterpartyLabels.userId,
				counterpartyLabels.key,
				counterpartyLabels.direction,
			],
			set: { snoozedUntil, updatedAt: now },
		});
}

type Group = {
	key: string;
	direction: Direction;
	name: string;
	count: number;
	cents: number;
	currency: string;
	lastAt: Date;
	payments: { at: Date; cents: number; id?: string }[];
};

/** Pure: the people to ask about, biggest amount first, each with its payments. */
export function pickAsks(
	rows: {
		key: string;
		direction: Direction;
		name: string;
		amount: string;
		currency: string;
		occurredAt: Date;
		id?: string;
	}[],
	labels: Labels,
	now: Date,
	max = ASK_MAX,
): CounterpartyAsk[] {
	const since = now.getTime() - ASK_DAYS * DAY_MS;
	const groups = new Map<string, Group>();
	for (const r of rows) {
		if (r.occurredAt.getTime() < since) continue;
		const label = labels.get(labelId(r.key, r.direction));
		if (answered(label)) continue;
		if (label?.snoozedUntil && label.snoozedUntil > now) continue;
		const id = `${labelId(r.key, r.direction)}|${r.currency}`;
		const cents = Math.round(Math.abs(Number(r.amount)) * 100);
		const g = groups.get(id);
		if (g) {
			g.count++;
			g.cents += cents;
			g.payments.push({ at: r.occurredAt, cents, id: r.id });
			if (r.occurredAt > g.lastAt) g.lastAt = r.occurredAt;
		} else
			groups.set(id, {
				key: r.key,
				direction: r.direction,
				name: r.name,
				count: 1,
				cents,
				currency: r.currency,
				lastAt: r.occurredAt,
				payments: [{ at: r.occurredAt, cents, id: r.id }],
			});
	}
	const seen = new Set<string>();
	return [...groups.values()]
		.sort(
			(a, b) => b.cents - a.cents || b.lastAt.getTime() - a.lastAt.getTime(),
		)
		.filter((g) => {
			const id = labelId(g.key, g.direction);
			if (seen.has(id)) return false;
			seen.add(id);
			return true;
		})
		.slice(0, max)
		.map((g) => ({
			key: g.key,
			direction: g.direction,
			name: g.name,
			count: g.count,
			total: { amount: (g.cents / 100).toFixed(2), currency: g.currency },
			lastAt: g.lastAt.toISOString(),
			guess: null,
			payments: g.payments
				.sort((a, b) => b.at.getTime() - a.at.getTime())
				.map((p) => ({
					occurredAt: p.at.toISOString(),
					amount: { amount: (p.cents / 100).toFixed(2), currency: g.currency },
					...(p.id ? { id: p.id } : {}),
				})),
		}));
}

async function guessInputs(userId: string, now: Date) {
	const from = new Date(now.getTime() - 43 * DAY_MS);
	const [rows, events] = await Promise.all([
		history(userId),
		db.query.calendarEvents.findMany({
			columns: { kind: true, startsAt: true, endsAt: true },
			where: (e, { and, eq, gte }) =>
				and(eq(e.userId, userId), gte(e.startsAt, from)),
		}),
	]);
	return { rows, events };
}

export async function asksFor(
	userId: string,
	now = new Date(),
): Promise<CounterpartyAsk[]> {
	// A regular payer Moosa can name (pay from a company) is never asked.
	await assumeRegular(userId).catch(() =>
		console.warn("[money] regular income not guessed"),
	);
	const [labels, out, incoming] = await Promise.all([
		labelsOf(userId),
		bankPurchases(userId),
		db.query.moneyIn.findMany({
			where: (m, { and, eq, isNull }) =>
				and(eq(m.userId, userId), isNull(m.category)),
		}),
	]);
	const asks = pickAsks(
		[
			...out
				.filter((r) => unsaid(r.category))
				.map((r) => ({
					id: r.id,
					key: keyOf(r),
					direction: "out" as const,
					name: r.merchantName ?? r.merchantRaw,
					amount: r.amount,
					currency: r.currency,
					occurredAt: r.occurredAt,
				})),
			...incoming.map((r) => ({
				key: r.payerKey,
				direction: "in" as const,
				name: r.payerName ?? "Someone",
				amount: r.amount,
				currency: r.currency,
				occurredAt: r.occurredAt,
			})),
		],
		labels,
		now,
	);
	const inputs = await guessInputs(userId, now).catch(() => null);
	if (!inputs) return asks;
	return asks.map((ask) =>
		ask.direction === "out"
			? { ...ask, guess: keyGuess(inputs, ask.key, ask.name) }
			: ask,
	);
}

function keyGuess(
	inputs: Awaited<ReturnType<typeof guessInputs>>,
	key: string,
	name: string,
): CategoryGuess | null {
	const rows = inputs.rows.filter(
		(r) => r.source === "bank" && keyOf(r) === key && unsaid(r.category),
	);
	const newest = rows[rows.length - 1];
	if (!newest) return null;
	return (
		savingGuess(name, rows) ?? guessFor(newest, inputs.rows, inputs.events)
	);
}

export async function guessOfKey(
	userId: string,
	key: string,
	name: string,
): Promise<CategoryGuess | null> {
	const inputs = await guessInputs(userId, new Date()).catch(() => null);
	return inputs ? keyGuess(inputs, key, name) : null;
}

/** One day's money in, oldest first. */
export async function moneyInOn(
	userId: string,
	date: string,
): Promise<MoneyInItem[]> {
	const from = new Date(Date.parse(`${date}T00:00:00Z`) - DAY_MS);
	const to = new Date(Date.parse(`${date}T00:00:00Z`) + 2 * DAY_MS);
	const [rows, labels] = await Promise.all([
		db.query.moneyIn.findMany({
			where: (m, { and, eq, gte, lt }) =>
				and(
					eq(m.userId, userId),
					gte(m.occurredAt, from),
					lt(m.occurredAt, to),
				),
			orderBy: (m, { asc }) => asc(m.occurredAt),
		}),
		labelsOf(userId),
	]);
	return rows
		.filter((r) => localDay(r.occurredAt) === date)
		.map((r) => ({
			id: r.id,
			money: { amount: r.amount, currency: r.currency },
			payer: r.payerName,
			key: r.payerKey,
			category: r.category,
			note: labels.get(labelId(r.payerKey, "in"))?.note ?? null,
			occurredAt: r.occurredAt.toISOString(),
		}));
}

/** What Moosa knows about the other side of one bank purchase, or null. */
export async function counterpartyOf(
	userId: string,
	transactionId: string,
): Promise<CounterpartyOf | null> {
	const row = await db.query.transactions.findFirst({
		where: (t, { and, eq }) =>
			and(eq(t.id, transactionId), eq(t.userId, userId)),
	});
	if (row?.source !== "bank") return null;
	const key = keyOf(row);
	const label = (await labelsOf(userId)).get(labelId(key, "out"));
	if (answered(label))
		return {
			key,
			direction: "out",
			label: { direction: "out", category: label.category, note: label.note },
			unknown: false,
			guess: null,
		};
	const unknown = unsaid(row.category);
	const inputs = unknown
		? await guessInputs(userId, new Date()).catch(() => null)
		: null;
	const self = inputs?.rows.find((r) => r.id === row.id);
	const same = (inputs?.rows ?? []).filter(
		(r) => r.source === "bank" && keyOf(r) === key && unsaid(r.category),
	);
	return {
		key,
		direction: "out",
		label: null,
		unknown,
		guess:
			inputs && self
				? (savingGuess(row.merchantName ?? row.merchantRaw, same) ??
					guessFor(self, inputs.rows, inputs.events))
				: null,
	};
}

/** Answers with a name to show, for "What Moosa knows about you". */
export async function peopleFor(userId: string) {
	const labels = [...(await labelsOf(userId)).values()].filter(answered);
	if (!labels.length) return [];
	const [out, incoming] = await Promise.all([
		bankPurchases(userId),
		db.query.moneyIn.findMany({ where: (m, { eq }) => eq(m.userId, userId) }),
	]);
	const names = new Map<string, { name: string; count: number }>();
	const see = (id: string, name: string) => {
		const n = names.get(id);
		names.set(id, { name: n?.name ?? name, count: (n?.count ?? 0) + 1 });
	};
	for (const r of out)
		see(labelId(keyOf(r), "out"), r.merchantName ?? r.merchantRaw);
	for (const r of incoming)
		see(labelId(r.payerKey, "in"), r.payerName ?? "Someone");
	return labels.map((l) => ({
		key: l.key,
		direction: l.direction,
		category: l.category,
		note: l.note,
		name: names.get(labelId(l.key, l.direction))?.name ?? null,
		count: names.get(labelId(l.key, l.direction))?.count ?? 0,
	}));
}

/**
 * #235: purchases at a shop the user said serves one of their goals. They
 * count as planned (a conscious choice) unless the user said otherwise on
 * the purchase itself.
 */
export async function towardGoalIds(
	userId: string,
	rows: {
		id: string;
		source: string;
		merchantName: string | null;
		merchantRaw: string;
	}[],
): Promise<string[]> {
	const keys = new Set(
		[...(await labelsOf(userId)).values()]
			.filter((l) => l.direction === "out" && l.goalId && l.category)
			.map((l) => l.key),
	);
	if (!keys.size) return [];
	return rows
		.filter((r) => r.source === "bank" && keys.has(keyOf(r)))
		.map((r) => r.id);
}

export async function readHiddenKeys(
	userId: string,
): Promise<Map<string, string | null>> {
	const [labels, purposed] = await Promise.all([
		labelsOf(userId),
		db
			.select({
				merchantName: transactions.merchantName,
				merchantRaw: transactions.merchantRaw,
			})
			.from(paymentPurposes)
			.innerJoin(
				transactions,
				eq(transactions.id, paymentPurposes.transactionId),
			)
			.where(eq(paymentPurposes.userId, userId)),
	]);
	const hidden = new Map<string, string | null>();
	for (const r of purposed)
		if (looksLikePerson(r.merchantName ?? r.merchantRaw) && !isBusiness(r))
			hidden.set(keyOf(r), null);
	for (const l of labels.values())
		if (l.direction === "out" && !l.shop) hidden.set(l.key, l.note ?? null);
	return hidden;
}

/** Keys whose names an AI must not see: unknown or answered bank payees. */
export async function hiddenKeys(
	userId: string,
): Promise<Map<string, string | null>> {
	// Never break a caller: unanswered payees are masked without this anyway.
	return readHiddenKeys(userId).catch(() => {
		console.warn("[money] labels not read");
		return new Map();
	});
}
