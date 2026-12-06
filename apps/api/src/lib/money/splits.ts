import {
	and,
	counterpartyLabels,
	db,
	eq,
	moneyIn,
	paymentPurposes,
	paymentSplits,
	sql,
	transactionFlags,
	transactions,
} from "@moosa/db";
import { keyOf, looksLikePerson } from "../categorise/names";
import { FIXED_CATEGORIES } from "../import/normalise";
import { localDay } from "../import/values";
import { daysBetween } from "../score/util";
import { ownCategoryIds } from "./origins";
import { setPurpose } from "./payments";

export const SPLIT_DAYS = 30;
export const SPLIT_WINDOW_DAYS = 3;
export const SPLIT_TOLERANCE = 0.12;

const DAY_MS = 86_400_000;
const PARTS = [
	[2, "half"],
	[3, "third"],
	[4, "quarter"],
] as const;

export type SplitPurchase = {
	id: string;
	key: string;
	amount: string;
	currency: string;
	occurredAt: Date;
	category: string | null;
	fixedCost: boolean;
};

export type SplitIncoming = {
	id: string;
	key: string;
	amount: string;
	currency: string;
	occurredAt: Date;
	category: string | null;
	personLike: boolean;
};

export type SplitDone = {
	transactionId: string;
	moneyInId: string | null;
	purchaseKey: string;
	payerKey: string | null;
	amount: string;
};

export type Offer = {
	moneyInId: string;
	transactionId: string;
	part: "half" | "third" | "quarter";
	learned: boolean;
	yours: string;
	currency: string;
};

const cents = (amount: string) => Math.round(Number(amount) * 100);

export function findSplits(
	purchases: SplitPurchase[],
	incoming: SplitIncoming[],
	done: SplitDone[],
	now: Date,
): Offer[] {
	const taken = new Set(done.map((d) => d.moneyInId));
	const pairs = new Set(
		done.flatMap((d) => (d.payerKey ? [`${d.purchaseKey}|${d.payerKey}`] : [])),
	);
	const used = new Map<string, number>();
	const use = (id: string, c: number) => used.set(id, (used.get(id) ?? 0) + c);
	for (const d of done) use(d.transactionId, cents(d.amount));
	const since = now.getTime() - SPLIT_DAYS * DAY_MS;
	const offers: { offer: Offer; at: number }[] = [];
	const candidates = incoming
		.filter(
			(i) =>
				i.occurredAt.getTime() >= since &&
				i.occurredAt.getTime() <= now.getTime() &&
				!taken.has(i.id) &&
				(i.category === null || i.category === "paid_back") &&
				i.personLike,
		)
		.sort((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime());
	for (const i of candidates) {
		const back = Number(i.amount);
		const day = localDay(i.occurredAt);
		const fits = purchases.flatMap((p) => {
			const apart = daysBetween(localDay(p.occurredAt), day);
			const left = cents(p.amount) - (used.get(p.id) ?? 0);
			if (
				p.currency !== i.currency ||
				p.fixedCost ||
				p.category === "transfer" ||
				p.category === "saved" ||
				apart < 0 ||
				apart > SPLIT_WINDOW_DAYS ||
				cents(i.amount) > left
			)
				return [];
			const paid = Number(p.amount);
			const [part] = PARTS.map(([k, part]) => ({
				part,
				error: Math.abs(paid / k - back) / (paid / k),
				fits: Math.abs(paid / k - back) <= SPLIT_TOLERANCE * (paid / k),
			}))
				.filter((x) => x.fits)
				.sort((a, b) => a.error - b.error);
			if (!part) return [];
			const learned = pairs.has(`${p.key}|${i.key}`);
			return [{ p, part: part.part, error: part.error, apart, left, learned }];
		});
		const [best] = fits.sort(
			(a, b) =>
				Number(b.learned) - Number(a.learned) ||
				a.error - b.error ||
				a.apart - b.apart ||
				b.p.occurredAt.getTime() - a.p.occurredAt.getTime(),
		);
		if (!best) continue;
		use(best.p.id, cents(i.amount));
		offers.push({
			at: i.occurredAt.getTime(),
			offer: {
				moneyInId: i.id,
				transactionId: best.p.id,
				part: best.part,
				learned: best.learned,
				yours: ((best.left - cents(i.amount)) / 100).toFixed(2),
				currency: i.currency,
			},
		});
	}
	return offers
		.sort(
			(a, b) =>
				Number(b.offer.learned) - Number(a.offer.learned) || b.at - a.at,
		)
		.map((o) => o.offer);
}

async function doneOf(userId: string): Promise<SplitDone[]> {
	const rows = await db
		.select({
			transactionId: paymentSplits.transactionId,
			moneyInId: paymentSplits.moneyInId,
			amount: paymentSplits.amount,
			merchantName: transactions.merchantName,
			merchantRaw: transactions.merchantRaw,
			payerKey: moneyIn.payerKey,
		})
		.from(paymentSplits)
		.innerJoin(transactions, eq(transactions.id, paymentSplits.transactionId))
		.leftJoin(moneyIn, eq(moneyIn.id, paymentSplits.moneyInId))
		.where(eq(paymentSplits.userId, userId));
	return rows.map((r) => ({
		transactionId: r.transactionId,
		moneyInId: r.moneyInId,
		purchaseKey: keyOf(r),
		payerKey: r.payerKey,
		amount: r.amount,
	}));
}

export async function offersFor(
	userId: string,
	now = new Date(),
	only?: { transactionId: string },
): Promise<Offer[]> {
	const since = (days: number) => new Date(now.getTime() - days * DAY_MS);
	const [purchaseRows, incomingRows, purposes, labels, done] =
		await Promise.all([
			db
				.select({
					id: transactions.id,
					merchantName: transactions.merchantName,
					merchantRaw: transactions.merchantRaw,
					amount: transactions.amount,
					currency: transactions.currency,
					occurredAt: transactions.occurredAt,
					category: transactions.category,
					fixedCost: transactionFlags.fixedCost,
				})
				.from(transactions)
				.leftJoin(
					transactionFlags,
					eq(transactionFlags.transactionId, transactions.id),
				)
				.where(
					sql`${transactions.userId} = ${userId} and ${transactions.occurredAt} >= ${since(SPLIT_DAYS + SPLIT_WINDOW_DAYS + 1)}`,
				),
			db
				.select({
					id: moneyIn.id,
					key: moneyIn.payerKey,
					payerName: moneyIn.payerName,
					amount: moneyIn.amount,
					currency: moneyIn.currency,
					occurredAt: moneyIn.occurredAt,
					category: moneyIn.category,
				})
				.from(moneyIn)
				.where(
					sql`${moneyIn.userId} = ${userId} and ${moneyIn.occurredAt} >= ${since(SPLIT_DAYS)}`,
				),
			db
				.select({
					id: paymentPurposes.moneyInId,
					category: paymentPurposes.category,
					noSplit: paymentPurposes.noSplit,
				})
				.from(paymentPurposes)
				.where(
					sql`${paymentPurposes.userId} = ${userId} and ${paymentPurposes.moneyInId} is not null`,
				),
			db
				.select({
					key: counterpartyLabels.key,
					category: counterpartyLabels.category,
					snoozedUntil: counterpartyLabels.snoozedUntil,
				})
				.from(counterpartyLabels)
				.where(
					and(
						eq(counterpartyLabels.userId, userId),
						eq(counterpartyLabels.direction, "in"),
					),
				),
			doneOf(userId),
		]);
	const purposeOf = new Map(purposes.map((p) => [p.id, p]));
	const labelOf = new Map(labels.map((l) => [l.key, l]));
	const purchases = purchaseRows
		.filter((p) => !only || p.id === only.transactionId)
		.map((p) => ({
			id: p.id,
			key: keyOf(p),
			amount: p.amount,
			currency: p.currency,
			occurredAt: p.occurredAt,
			category: p.category,
			fixedCost:
				(p.fixedCost ?? false) || FIXED_CATEGORIES.has(p.category ?? ""),
		}));
	const incoming = incomingRows.flatMap((i) => {
		const purpose = purposeOf.get(i.id);
		const label = labelOf.get(i.key);
		if (purpose && (purpose.category !== null || purpose.noSplit)) return [];
		if (label?.snoozedUntil && label.snoozedUntil > now) return [];
		return [
			{
				id: i.id,
				key: i.key,
				amount: i.amount,
				currency: i.currency,
				occurredAt: i.occurredAt,
				category: i.category,
				personLike:
					looksLikePerson(i.payerName ?? "") || label?.category === "paid_back",
			},
		];
	});
	return findSplits(purchases, incoming, done, now);
}

export async function addSplit(
	userId: string,
	input: {
		transactionId: string;
		moneyInId?: string | null;
		amount?: string | null;
	},
): Promise<
	| { ok: true; splitId: string }
	| {
			ok: false;
			reason: "not_found" | "currency" | "too_much" | "already" | "bad";
	  }
> {
	const moneyInId = input.moneyInId ?? null;
	if ((moneyInId === null) === (input.amount == null))
		return { ok: false, reason: "bad" };
	if (input.amount != null && !(cents(input.amount) > 0))
		return { ok: false, reason: "bad" };
	const [purchase] = await db
		.select({ amount: transactions.amount, currency: transactions.currency })
		.from(transactions)
		.where(
			and(
				eq(transactions.id, input.transactionId),
				eq(transactions.userId, userId),
			),
		);
	if (!purchase) return { ok: false, reason: "not_found" };
	let amount = input.amount ?? "0";
	if (moneyInId) {
		const [back] = await db
			.select({ amount: moneyIn.amount, currency: moneyIn.currency })
			.from(moneyIn)
			.where(and(eq(moneyIn.id, moneyInId), eq(moneyIn.userId, userId)));
		if (!back) return { ok: false, reason: "not_found" };
		if (back.currency !== purchase.currency)
			return { ok: false, reason: "currency" };
		const [split] = await db
			.select({ id: paymentSplits.id })
			.from(paymentSplits)
			.where(eq(paymentSplits.moneyInId, moneyInId));
		if (split || (await ownCategoryIds(userId, "in")).has(moneyInId))
			return { ok: false, reason: "already" };
		amount = back.amount;
	}
	const result = await db.transaction(async (tx) => {
		await tx
			.select({ id: transactions.id })
			.from(transactions)
			.where(eq(transactions.id, input.transactionId))
			.for("update");
		const [sum] = await tx
			.select({
				total: sql<string>`coalesce(sum(${paymentSplits.amount}), 0)`,
			})
			.from(paymentSplits)
			.where(eq(paymentSplits.transactionId, input.transactionId));
		if (cents(sum.total) + cents(amount) > cents(purchase.amount))
			return { ok: false, reason: "too_much" } as const;
		const [row] = await tx
			.insert(paymentSplits)
			.values({
				userId,
				transactionId: input.transactionId,
				moneyInId,
				amount,
				currency: purchase.currency,
			})
			.onConflictDoNothing()
			.returning({ id: paymentSplits.id });
		return row
			? ({ ok: true, splitId: row.id } as const)
			: ({ ok: false, reason: "already" } as const);
	});
	if (result.ok && moneyInId)
		await setPurpose(userId, "in", moneyInId, { category: "paid_back" });
	return result;
}

export async function removeSplit(
	userId: string,
	splitId: string,
): Promise<
	| {
			ok: true;
			split: {
				transactionId: string;
				moneyInId: string | null;
				amount: string;
			};
	  }
	| { ok: false }
> {
	const [split] = await db
		.delete(paymentSplits)
		.where(and(eq(paymentSplits.id, splitId), eq(paymentSplits.userId, userId)))
		.returning({
			transactionId: paymentSplits.transactionId,
			moneyInId: paymentSplits.moneyInId,
			amount: paymentSplits.amount,
		});
	if (!split) return { ok: false };
	if (split.moneyInId)
		await setPurpose(userId, "in", split.moneyInId, { category: null });
	return { ok: true, split };
}

export async function splitsOf(
	userId: string,
	transactionId: string,
): Promise<
	{ id: string; moneyInId: string | null; amount: string; currency: string }[]
> {
	return db
		.select({
			id: paymentSplits.id,
			moneyInId: paymentSplits.moneyInId,
			amount: paymentSplits.amount,
			currency: paymentSplits.currency,
		})
		.from(paymentSplits)
		.where(
			and(
				eq(paymentSplits.userId, userId),
				eq(paymentSplits.transactionId, transactionId),
			),
		)
		.orderBy(paymentSplits.createdAt);
}

export async function sharesOf(userId: string): Promise<Map<string, number>> {
	const rows = await db
		.select({ id: paymentSplits.transactionId, amount: paymentSplits.amount })
		.from(paymentSplits)
		.where(eq(paymentSplits.userId, userId));
	const shares = new Map<string, number>();
	for (const r of rows)
		shares.set(r.id, (shares.get(r.id) ?? 0) + cents(r.amount));
	return shares;
}

export function yourPart<T extends { id: string; amount: string }>(
	rows: T[],
	shares: ReadonlyMap<string, number>,
): (T & { paid?: string })[] {
	return rows.map((r) => {
		const share = shares.get(r.id);
		if (!share) return r;
		const stored = cents(r.amount);
		const part = Math.sign(stored) * Math.max(0, Math.abs(stored) - share);
		return part === stored
			? r
			: { ...r, amount: (part / 100).toFixed(2), paid: r.amount };
	});
}
