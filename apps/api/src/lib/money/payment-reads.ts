import {
	and,
	counterpartyLabels,
	db,
	eq,
	inArray,
	moneyIn,
	paymentGroups,
	paymentPurposes,
	paymentSplits,
	sql,
	transactions,
} from "@moosa/db";
import type {
	CategoryGuess,
	Money,
	PaymentDetail,
	PaymentGroup,
	PaymentGroupDetail,
	SplitOffer,
} from "@moosa/shared";
import { keyOf } from "../categorise/names";
import { localDay } from "../import/values";
import { formatMoney } from "../money";
import { type Offer, offersFor, sharesOf, splitsOf, yourPart } from "./splits";
import { choicesFor, optionLabel, subjectOf } from "./teach";

const NEAR = 1.5;

const dayFormat = (options: Intl.DateTimeFormatOptions) => {
	const format = new Intl.DateTimeFormat("en-GB", {
		timeZone: "UTC",
		...options,
	});
	return (at: Date) => format.format(new Date(`${localDay(at)}T12:00:00Z`));
};
const shortDay = dayFormat({ day: "numeric", month: "short" });
const weekday = dayFormat({ weekday: "long" });

const nameOf = (r: { merchantName: string | null; merchantRaw: string }) =>
	r.merchantName ?? r.merchantRaw;

const units = (amount: string) => Math.abs(Number(amount));
const cents = (amount: string) => Math.round(units(amount) * 100);
const moneyOf = (amount: string, currency: string): Money => ({
	amount,
	currency,
});

export function suggestPurpose(
	target: { key: string; amount: string; currency: string },
	earlier: {
		key: string;
		amount: string;
		currency: string;
		category: string;
		occurredAt: Date;
	}[],
	labelCategory: string | null,
): CategoryGuess | null {
	const amount = units(target.amount);
	const gap = (e: { amount: string }) => Math.abs(units(e.amount) - amount);
	const [near] = earlier
		.filter(
			(e) =>
				e.key === target.key &&
				e.currency === target.currency &&
				units(e.amount) <= amount * NEAR &&
				units(e.amount) * NEAR >= amount,
		)
		.sort(
			(a, b) =>
				gap(a) - gap(b) || b.occurredAt.getTime() - a.occurredAt.getTime(),
		);
	if (near)
		return {
			category: near.category,
			why: `Like your ${formatMoney(units(near.amount), near.currency)} to them on ${shortDay(near.occurredAt)}`,
		};
	if (labelCategory)
		return { category: labelCategory, why: "Your answer for them" };
	return null;
}

export function splitHint(offer: SplitOffer): string {
	return `Paid back for ${weekday(new Date(offer.purchase.occurredAt))}'s ${offer.purchase.name}?`;
}

async function shown(userId: string, offers: Offer[]): Promise<SplitOffer[]> {
	if (!offers.length) return [];
	const [purchases, backs] = await Promise.all([
		db
			.select({
				id: transactions.id,
				merchantName: transactions.merchantName,
				merchantRaw: transactions.merchantRaw,
				amount: transactions.amount,
				currency: transactions.currency,
				occurredAt: transactions.occurredAt,
			})
			.from(transactions)
			.where(
				and(
					eq(transactions.userId, userId),
					inArray(
						transactions.id,
						offers.map((o) => o.transactionId),
					),
				),
			),
		db
			.select({
				id: moneyIn.id,
				payerName: moneyIn.payerName,
				amount: moneyIn.amount,
				currency: moneyIn.currency,
				occurredAt: moneyIn.occurredAt,
			})
			.from(moneyIn)
			.where(
				and(
					eq(moneyIn.userId, userId),
					inArray(
						moneyIn.id,
						offers.map((o) => o.moneyInId),
					),
				),
			),
	]);
	const purchaseOf = new Map(purchases.map((p) => [p.id, p]));
	const backOf = new Map(backs.map((b) => [b.id, b]));
	return offers.flatMap((o) => {
		const p = purchaseOf.get(o.transactionId);
		const b = backOf.get(o.moneyInId);
		if (!p || !b) return [];
		return [
			{
				moneyInId: o.moneyInId,
				transactionId: o.transactionId,
				part: o.part,
				learned: o.learned,
				yours: moneyOf(o.yours, o.currency),
				purchase: {
					name: nameOf(p),
					paid: moneyOf(p.amount, p.currency),
					occurredAt: p.occurredAt.toISOString(),
				},
				back: {
					from: b.payerName ?? "Someone",
					amount: moneyOf(b.amount, b.currency),
					occurredAt: b.occurredAt.toISOString(),
				},
			},
		];
	});
}

export async function splitOffers(
	userId: string,
	now = new Date(),
): Promise<SplitOffer[]> {
	return shown(userId, await offersFor(userId, now));
}

export async function paymentDetail(
	userId: string,
	transactionId: string,
	now = new Date(),
): Promise<PaymentDetail | null> {
	const [tx] = await db
		.select({
			merchantName: transactions.merchantName,
			merchantRaw: transactions.merchantRaw,
			amount: transactions.amount,
			currency: transactions.currency,
			occurredAt: transactions.occurredAt,
		})
		.from(transactions)
		.where(
			and(eq(transactions.id, transactionId), eq(transactions.userId, userId)),
		);
	if (!tx) return null;
	const key = keyOf(tx);
	const [[purpose], splits, offers, label, earlier] = await Promise.all([
		db
			.select({
				category: paymentPurposes.category,
				note: paymentPurposes.note,
				groupId: paymentGroups.id,
				groupName: paymentGroups.name,
			})
			.from(paymentPurposes)
			.leftJoin(paymentGroups, eq(paymentGroups.id, paymentPurposes.groupId))
			.where(
				and(
					eq(paymentPurposes.userId, userId),
					eq(paymentPurposes.transactionId, transactionId),
				),
			),
		splitsOf(userId, transactionId),
		offersFor(userId, now, { transactionId }),
		db.query.counterpartyLabels.findFirst({
			where: and(
				eq(counterpartyLabels.userId, userId),
				eq(counterpartyLabels.key, key),
				eq(counterpartyLabels.direction, "out"),
			),
		}),
		db
			.select({
				merchantName: transactions.merchantName,
				merchantRaw: transactions.merchantRaw,
				amount: transactions.amount,
				currency: transactions.currency,
				occurredAt: transactions.occurredAt,
				category: paymentPurposes.category,
			})
			.from(paymentPurposes)
			.innerJoin(
				transactions,
				eq(transactions.id, paymentPurposes.transactionId),
			)
			.where(
				and(
					eq(paymentPurposes.userId, userId),
					sql`${paymentPurposes.category} is not null`,
					sql`${transactions.occurredAt} < ${tx.occurredAt}`,
				),
			),
	]);
	const linked = splits.flatMap((s) => (s.moneyInId ? [s.moneyInId] : []));
	const backs = linked.length
		? await db
				.select({
					id: moneyIn.id,
					payerName: moneyIn.payerName,
					occurredAt: moneyIn.occurredAt,
				})
				.from(moneyIn)
				.where(and(eq(moneyIn.userId, userId), inArray(moneyIn.id, linked)))
		: [];
	const backOf = new Map(backs.map((b) => [b.id, b]));
	const [offer] = await shown(userId, offers.slice(0, 1));
	const own = purpose?.category ?? null;
	const suggested =
		own === null
			? suggestPurpose(
					{ key, amount: tx.amount, currency: tx.currency },
					earlier.flatMap((e) =>
						e.category ? [{ ...e, key: keyOf(e), category: e.category }] : [],
					),
					label?.category || null,
				)
			: null;
	const subject = subjectOf(nameOf(tx));
	const ids = [
		own ?? suggested?.category,
		...choicesFor("out", subject),
		"gift",
	].filter((id): id is string => Boolean(id));
	return {
		purpose: purpose
			? {
					category: purpose.category,
					note: purpose.note,
					group:
						purpose.groupId && purpose.groupName
							? { id: purpose.groupId, name: purpose.groupName }
							: null,
				}
			: null,
		split: splits.length
			? {
					paid: moneyOf(tx.amount, tx.currency),
					others: splits.map((s) => {
						const back = s.moneyInId ? backOf.get(s.moneyInId) : undefined;
						return {
							splitId: s.id,
							amount: moneyOf(s.amount, s.currency),
							from: back?.payerName ?? null,
							at: back ? back.occurredAt.toISOString() : null,
						};
					}),
				}
			: null,
		offer: offer ?? null,
		suggested,
		choices: [...new Set(ids)].map((id) => ({
			id,
			label: optionLabel(id, "out", subject),
		})),
	};
}

type OutMember = {
	groupId: string | null;
	id: string;
	merchantName: string | null;
	merchantRaw: string;
	amount: string;
	currency: string;
	occurredAt: Date;
};
type InMember = {
	groupId: string | null;
	id: string;
	payerName: string | null;
	amount: string;
	currency: string;
	occurredAt: Date;
};

async function membersOf(
	userId: string,
): Promise<{ out: OutMember[]; in: InMember[] }> {
	const grouped = and(
		eq(paymentPurposes.userId, userId),
		sql`${paymentPurposes.groupId} is not null`,
	);
	const [out, incoming, shares] = await Promise.all([
		db
			.select({
				groupId: paymentPurposes.groupId,
				id: transactions.id,
				merchantName: transactions.merchantName,
				merchantRaw: transactions.merchantRaw,
				amount: transactions.amount,
				currency: transactions.currency,
				occurredAt: transactions.occurredAt,
			})
			.from(paymentPurposes)
			.innerJoin(
				transactions,
				eq(transactions.id, paymentPurposes.transactionId),
			)
			.where(grouped),
		db
			.select({
				groupId: paymentPurposes.groupId,
				id: moneyIn.id,
				payerName: moneyIn.payerName,
				amount: moneyIn.amount,
				currency: moneyIn.currency,
				occurredAt: moneyIn.occurredAt,
			})
			.from(paymentPurposes)
			.innerJoin(moneyIn, eq(moneyIn.id, paymentPurposes.moneyInId))
			.where(grouped),
		sharesOf(userId),
	]);
	return { out: yourPart(out, shares), in: incoming };
}

function summaryOf(
	group: { id: string; name: string },
	out: OutMember[],
	incoming: InMember[],
): PaymentGroup {
	const totals = new Map<string, number>();
	for (const r of out)
		totals.set(r.currency, (totals.get(r.currency) ?? 0) + cents(r.amount));
	const times = [...out, ...incoming].map((r) => r.occurredAt.getTime());
	return {
		id: group.id,
		name: group.name,
		count: out.length + incoming.length,
		totals: [...totals]
			.sort((a, b) => b[1] - a[1])
			.map(([currency, c]) => moneyOf((c / 100).toFixed(2), currency)),
		from: times.length ? new Date(Math.min(...times)).toISOString() : null,
		to: times.length ? new Date(Math.max(...times)).toISOString() : null,
	};
}

export async function groupsFor(userId: string): Promise<PaymentGroup[]> {
	const [groups, members] = await Promise.all([
		db
			.select({ id: paymentGroups.id, name: paymentGroups.name })
			.from(paymentGroups)
			.where(eq(paymentGroups.userId, userId)),
		membersOf(userId),
	]);
	return groups
		.flatMap((g) => {
			const out = members.out.filter((r) => r.groupId === g.id);
			const incoming = members.in.filter((r) => r.groupId === g.id);
			return out.length + incoming.length ? [summaryOf(g, out, incoming)] : [];
		})
		.sort((a, b) => (b.to ?? "").localeCompare(a.to ?? ""));
}

const newestFirst = (a: { occurredAt: Date }, b: { occurredAt: Date }) =>
	b.occurredAt.getTime() - a.occurredAt.getTime();

export async function groupDetail(
	userId: string,
	groupId: string,
): Promise<PaymentGroupDetail | null> {
	const [group] = await db
		.select({ id: paymentGroups.id, name: paymentGroups.name })
		.from(paymentGroups)
		.where(
			and(eq(paymentGroups.id, groupId), eq(paymentGroups.userId, userId)),
		);
	if (!group) return null;
	const members = await membersOf(userId);
	const out = members.out.filter((r) => r.groupId === groupId);
	const incoming = members.in.filter((r) => r.groupId === groupId);
	return {
		...summaryOf(group, out, incoming),
		payments: out.sort(newestFirst).map((r) => ({
			transactionId: r.id,
			name: nameOf(r),
			money: moneyOf(r.amount, r.currency),
			occurredAt: r.occurredAt.toISOString(),
		})),
		moneyIn: incoming.sort(newestFirst).map((r) => ({
			id: r.id,
			name: r.payerName ?? "Someone",
			money: moneyOf(r.amount, r.currency),
			occurredAt: r.occurredAt.toISOString(),
		})),
	};
}

export async function learnedPairs(
	userId: string,
): Promise<{ shop: string; with: string | null; count: number }[]> {
	const rows = await db
		.select({
			merchantName: transactions.merchantName,
			merchantRaw: transactions.merchantRaw,
			payerKey: moneyIn.payerKey,
			payerName: moneyIn.payerName,
		})
		.from(paymentSplits)
		.innerJoin(transactions, eq(transactions.id, paymentSplits.transactionId))
		.innerJoin(moneyIn, eq(moneyIn.id, paymentSplits.moneyInId))
		.where(eq(paymentSplits.userId, userId))
		.orderBy(transactions.occurredAt);
	const pairs = new Map<
		string,
		{ shop: string; with: string | null; count: number }
	>();
	for (const r of rows) {
		const pair = `${keyOf(r)}|${r.payerKey}`;
		pairs.set(pair, {
			shop: nameOf(r),
			with: r.payerName,
			count: (pairs.get(pair)?.count ?? 0) + 1,
		});
	}
	return [...pairs.values()].sort((a, b) => b.count - a.count);
}
