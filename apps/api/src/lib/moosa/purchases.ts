import {
	db,
	eq,
	inArray,
	sql,
	transactionFlags,
	transactions,
} from "@moosa/db";
import { categoryWords, type PurchaseContextKind } from "@moosa/shared";
import { shopName } from "../habits/claims";
import type { HabitRow } from "../habits/facts";
import { FIXED_CATEGORIES } from "../import/normalise";
import { localDay, localTime } from "../import/values";
import { formatMoney } from "../money";
import { ownNotes } from "../money/payments";
import { sharesOf, yourPart } from "../money/splits";
import { hiddenKeys, looksLikePerson, maskPeople } from "../money/store";
import { addDays, daysBetween } from "../score/util";

export const RECENT_MAX = 40;

export type PurchaseRow = HabitRow & { id: string; paid?: string };
export type SaidKinds = Map<string, PurchaseContextKind | null>;

export type PackPurchase = {
	ref?: string;
	day: string;
	time: string | null;
	merchant: string | null;
	category: string | null;
	amount: string;
	currency: string;
	paid?: string;
	said?: PurchaseContextKind | null;
};

const dayName = new Intl.DateTimeFormat("en-US", {
	timeZone: "UTC",
	weekday: "long",
});
const shortDay = new Intl.DateTimeFormat("en-GB", {
	timeZone: "UTC",
	weekday: "short",
	day: "numeric",
	month: "short",
});
const noon = (date: string) => new Date(`${date}T12:00:00Z`);

export function dayLabel(date: string, today: string): string {
	const ago = daysBetween(date, today);
	if (ago === 0) return "today";
	if (ago === 1) return "yesterday";
	if (ago >= 2 && ago <= 6) return dayName.format(noon(date));
	return shortDay.format(noon(date));
}

const capitalise = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function nameOf(row: PurchaseRow): string | null {
	const { source } = row as PurchaseRow & { source?: string };
	const own =
		source === "manual"
			? (row.merchantName ?? row.merchantRaw).replace(/\s+/g, " ").trim()
			: "";
	return (
		shopName(row) ??
		(own && own.length <= 40 && !looksLikePerson(own) ? own : null)
	);
}

export function purchaseTitle(row: PurchaseRow, today: string): string {
	const p = packPurchase(row, today);
	const lead =
		p.merchant ?? (p.category ? capitalise(p.category) : "A purchase");
	return `${lead} · ${formatMoney(Number(p.amount), p.currency)} · ${p.day}`;
}

export function packPurchase(row: PurchaseRow, today: string): PackPurchase {
	return {
		day: dayLabel(localDay(row.occurredAt), today),
		time: row.dateOnly ? null : localTime(row.occurredAt),
		merchant: nameOf(row),
		category: row.category ? categoryWords(row.category) : null,
		amount: row.amount,
		currency: row.currency,
		...(row.paid ? { paid: row.paid } : {}),
	};
}

export function recentFor(
	rows: PurchaseRow[],
	said: SaidKinds,
	today: string,
): {
	recent: PackPurchase[];
	purchases: Map<string, { id: string; title: string }>;
} {
	const recent: PackPurchase[] = [];
	const purchases = new Map<string, { id: string; title: string }>();
	rows
		.filter((r) => !r.fixedCost)
		.sort((a, b) => b.occurredAt.getTime() - a.occurredAt.getTime())
		.slice(0, RECENT_MAX)
		.forEach((row, i) => {
			const ref = `p${i + 1}`;
			recent.push({
				ref,
				...packPurchase(row, today),
				said: said.get(row.id) ?? null,
			});
			purchases.set(ref, { id: row.id, title: purchaseTitle(row, today) });
		});
	return { recent, purchases };
}

const purchaseColumns = {
	id: transactions.id,
	amount: transactions.amount,
	currency: transactions.currency,
	merchantRaw: transactions.merchantRaw,
	merchantName: transactions.merchantName,
	category: transactions.category,
	occurredAt: transactions.occurredAt,
	fixedCost: transactionFlags.fixedCost,
	dateOnly: transactionFlags.dateOnly,
	source: transactions.source,
};

async function readyForAi(
	userId: string,
	rows: {
		id: string;
		amount: string;
		currency: string;
		merchantRaw: string;
		merchantName: string | null;
		category: string | null;
		occurredAt: Date;
		fixedCost: boolean | null;
		dateOnly: boolean | null;
		source: string;
	}[],
): Promise<PurchaseRow[]> {
	// #199: a bank payment to someone Moosa doesn't know, or one the user
	// labelled, is often a private person: their name never reaches an AI.
	const [hidden, shares, own] = await Promise.all([
		hiddenKeys(userId),
		sharesOf(userId),
		ownNotes(userId),
	]);
	return maskPeople(yourPart(rows, shares), hidden, own).map((r) => ({
		...r,
		fixedCost: (r.fixedCost ?? false) || FIXED_CATEGORIES.has(r.category ?? ""),
		dateOnly: r.dateOnly ?? false,
	}));
}

export async function loadPurchases(
	userId: string,
	from: string,
	to: string,
): Promise<PurchaseRow[]> {
	const rows = await db
		.select(purchaseColumns)
		.from(transactions)
		.leftJoin(
			transactionFlags,
			eq(transactionFlags.transactionId, transactions.id),
		)
		.where(
			sql`${transactions.userId} = ${userId} and ${transactions.occurredAt} >= ${new Date(`${addDays(from, -1)}T00:00:00Z`)} and ${transactions.occurredAt} < ${new Date(`${addDays(to, 2)}T00:00:00Z`)}`,
		)
		.orderBy(sql`${transactions.occurredAt} desc`);
	return readyForAi(
		userId,
		rows.filter((r) => {
			const day = localDay(r.occurredAt);
			return day >= from && day <= to;
		}),
	);
}

export async function loadPurchasesByIds(
	userId: string,
	ids: string[],
): Promise<PurchaseRow[]> {
	if (ids.length === 0) return [];
	const rows = await db
		.select(purchaseColumns)
		.from(transactions)
		.leftJoin(
			transactionFlags,
			eq(transactionFlags.transactionId, transactions.id),
		)
		.where(
			sql`${transactions.userId} = ${userId} and ${inArray(transactions.id, ids)}`,
		)
		.orderBy(sql`${transactions.occurredAt} desc`);
	return readyForAi(userId, rows);
}

export function mainCurrency(rows: { amount: string; currency: string }[]) {
	const sums = new Map<string, { n: number; total: number }>();
	for (const r of rows) {
		const s = sums.get(r.currency) ?? { n: 0, total: 0 };
		sums.set(r.currency, { n: s.n + 1, total: s.total + Number(r.amount) });
	}
	const [currency, main] = [...sums].sort((a, b) => b[1].n - a[1].n)[0] ?? [
		null,
		{ total: 0 },
	];
	return { currency, total: main.total.toFixed(2) };
}

export async function loadSaid(
	userId: string,
	ids: string[],
): Promise<SaidKinds> {
	if (ids.length === 0) return new Map();
	const rows = await db.query.purchaseContext.findMany({
		where: (c, { and, eq, inArray }) =>
			and(eq(c.userId, userId), inArray(c.transactionId, ids)),
	});
	return new Map(rows.map((r) => [r.transactionId, r.kind]));
}
