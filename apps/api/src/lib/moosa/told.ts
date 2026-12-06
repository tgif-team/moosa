import {
	and,
	counterpartyLabels,
	db,
	eq,
	inArray,
	moneyIn,
	purchaseContext,
	sql,
	transactions,
} from "@moosa/db";
import { keyOf } from "../categorise/names";
import { formatMoney } from "../money";
import {
	loadPurchasesByIds,
	type PurchaseRow,
	purchaseTitle,
} from "./purchases";

export const TOLD_MAX = 40;

export type ToldLink = {
	words: string;
	purchases: string[];
	moneyIn: string[];
};
export type ToldLine = { ref: string; words: string; about: string };
type Money = { id: string; key: string; amount: string; currency: string };
export type Told = { lines: ToldLine[]; links: Map<string, ToldLink> };

export function toldLines(input: {
	notes: {
		transactionId: string;
		note: string;
		updatedAt: Date;
		purchase: PurchaseRow | null;
	}[];
	labels: {
		key: string;
		direction: "in" | "out";
		note: string;
		updatedAt: Date;
	}[];
	out: Money[];
	incoming: Money[];
	today: string;
}): Told {
	const items = [
		...input.notes.map((n) => ({
			at: n.updatedAt,
			words: n.note,
			about: n.purchase
				? `a purchase: ${purchaseTitle(n.purchase, input.today)}`
				: "a purchase",
			purchases: n.purchase ? [n.transactionId] : [],
			moneyIn: [] as string[],
		})),
		...input.labels.map((l) => {
			if (l.direction === "in") {
				const ids = input.incoming.filter((r) => r.key === l.key);
				return {
					at: l.updatedAt,
					words: l.note,
					about: `money from a friend (${ids.length})`,
					purchases: [] as string[],
					moneyIn: ids.map((r) => r.id),
				};
			}
			const rows = input.out.filter((r) => r.key === l.key);
			const sums = new Map<string, { n: number; total: number }>();
			for (const r of rows) {
				const s = sums.get(r.currency) ?? { n: 0, total: 0 };
				sums.set(r.currency, { n: s.n + 1, total: s.total + Number(r.amount) });
			}
			const [currency, main] = [...sums].sort((a, b) => b[1].n - a[1].n)[0] ?? [
				"HUF",
				{ total: 0 },
			];
			return {
				at: l.updatedAt,
				words: l.note,
				about: `payments to a friend (${rows.length}, ${formatMoney(main.total, currency)})`,
				purchases: rows.map((r) => r.id),
				moneyIn: [] as string[],
			};
		}),
	]
		.sort((a, b) => b.at.getTime() - a.at.getTime())
		.slice(0, TOLD_MAX);
	const lines: ToldLine[] = [];
	const links = new Map<string, ToldLink>();
	items.forEach((it, i) => {
		const ref = `w${i + 1}`;
		lines.push({ ref, words: it.words, about: it.about });
		links.set(ref, {
			words: it.words,
			purchases: it.purchases,
			moneyIn: it.moneyIn,
		});
	});
	return { lines, links };
}

export async function loadTold(userId: string, today: string): Promise<Told> {
	const [noteRows, labelRows] = await Promise.all([
		db
			.select({
				transactionId: purchaseContext.transactionId,
				note: purchaseContext.note,
				updatedAt: purchaseContext.updatedAt,
			})
			.from(purchaseContext)
			.where(
				and(
					eq(purchaseContext.userId, userId),
					sql`${purchaseContext.note} is not null`,
				),
			),
		db
			.select()
			.from(counterpartyLabels)
			.where(
				and(
					eq(counterpartyLabels.userId, userId),
					sql`${counterpartyLabels.note} is not null`,
				),
			),
	]);
	const notes = noteRows.filter((n) => n.note?.trim());
	const labels = labelRows.filter((l) => l.note?.trim());
	const has = (direction: "in" | "out") =>
		labels.some((l) => l.direction === direction);
	const [purchases, bank, incoming] = await Promise.all([
		loadPurchasesByIds(
			userId,
			notes.map((n) => n.transactionId),
		),
		!has("out")
			? []
			: db
					.select({
						id: transactions.id,
						merchantName: transactions.merchantName,
						merchantRaw: transactions.merchantRaw,
						amount: transactions.amount,
						currency: transactions.currency,
					})
					.from(transactions)
					.where(
						and(
							eq(transactions.userId, userId),
							inArray(transactions.source, ["bank", "import"]),
						),
					),
		!has("in")
			? []
			: db
					.select({
						id: moneyIn.id,
						key: moneyIn.payerKey,
						amount: moneyIn.amount,
						currency: moneyIn.currency,
					})
					.from(moneyIn)
					.where(eq(moneyIn.userId, userId)),
	]);
	const byId = new Map(purchases.map((p) => [p.id, p]));
	return toldLines({
		notes: notes.map((n) => ({
			transactionId: n.transactionId,
			note: (n.note as string).trim(),
			updatedAt: n.updatedAt,
			purchase: byId.get(n.transactionId) ?? null,
		})),
		labels: labels.map((l) => ({
			key: l.key,
			direction: l.direction,
			note: (l.note as string).trim(),
			updatedAt: l.updatedAt,
		})),
		out: bank.map((r) => ({ ...r, key: keyOf(r) })),
		incoming,
		today,
	});
}
