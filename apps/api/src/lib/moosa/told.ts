import {
	and,
	counterpartyLabels,
	db,
	eq,
	inArray,
	moneyIn,
	paymentGroups,
	paymentPurposes,
	purchaseContext,
	sql,
	transactions,
} from "@moosa/db";
import { saysNotKnown } from "@moosa/shared";
import { keyOf } from "../categorise/names";
import { formatMoney } from "../money";
import {
	loadPurchasesByIds,
	mainCurrency,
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

const STOPWORDS = new Set(
	"my the a an of for to in on at and or how much many what were was is are did do i me past last couple months month weeks week days day spend spent expenses cost costs money total az egy es hogy mennyi volt".split(
		" ",
	),
);

const meaningful = (text: string) =>
	text
		.toLowerCase()
		.normalize("NFD")
		.replace(/\p{M}/gu, "")
		.split(/[^\p{L}\p{N}]+/u)
		.filter((w) => w.length >= 3 && !STOPWORDS.has(w));

export function toldRefsFor(question: string, lines: ToldLine[]): string[] {
	const asked = meaningful(question);
	return lines
		.filter((l) =>
			meaningful(l.words).some((w) =>
				asked.some((q) => w.startsWith(q) || q.startsWith(w)),
			),
		)
		.map((l) => l.ref);
}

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
	purposes: {
		id: string;
		note: string;
		updatedAt: Date;
		purchase: PurchaseRow | null;
	}[];
	groups: {
		name: string;
		purchases: string[];
		count: number;
		total: string | null;
		currency: string | null;
		updatedAt: Date;
	}[];
	out: Money[];
	incoming: Money[];
	today: string;
}): Told {
	const purchaseAbout = (row: PurchaseRow | null) =>
		row ? `a purchase: ${purchaseTitle(row, input.today)}` : "a purchase";
	const items = [
		...input.notes.map((n) => ({
			at: n.updatedAt,
			words: n.note,
			about: purchaseAbout(n.purchase),
			purchases: n.purchase ? [n.transactionId] : [],
			moneyIn: [] as string[],
		})),
		...input.purposes.map((p) => ({
			at: p.updatedAt,
			words: p.note,
			about: purchaseAbout(p.purchase),
			purchases: [p.id],
			moneyIn: [] as string[],
		})),
		...input.groups.map((g) => ({
			at: g.updatedAt,
			words: g.name,
			about:
				g.total && g.currency
					? `${g.count} payments, ${formatMoney(Number(g.total), g.currency)}`
					: `${g.count} payments`,
			purchases: g.purchases,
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
			const { currency, total } = mainCurrency(rows);
			return {
				at: l.updatedAt,
				words: l.note,
				about: `payments to a friend (${rows.length}, ${formatMoney(Number(total), currency ?? "HUF")})`,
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
	const [noteRows, labelRows, purposeRows] = await Promise.all([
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
		db
			.select({
				id: paymentPurposes.transactionId,
				note: paymentPurposes.note,
				updatedAt: paymentPurposes.updatedAt,
				group: paymentGroups.name,
			})
			.from(paymentPurposes)
			.leftJoin(paymentGroups, eq(paymentGroups.id, paymentPurposes.groupId))
			.where(
				and(
					eq(paymentPurposes.userId, userId),
					sql`${paymentPurposes.transactionId} is not null`,
					sql`(${paymentPurposes.note} is not null or ${paymentPurposes.groupId} is not null)`,
				),
			),
	]);
	const notes = noteRows.filter((n) => n.note?.trim() && !saysNotKnown(n.note));
	const labels = labelRows.filter(
		(l) => l.note?.trim() && !saysNotKnown(l.note),
	);
	const purposes = purposeRows.filter(
		(p) => p.note?.trim() && !saysNotKnown(p.note),
	);
	const byGroup = new Map<string, { ids: string[]; at: Date }>();
	for (const p of purposeRows) {
		if (!p.group) continue;
		const g = byGroup.get(p.group) ?? { ids: [], at: p.updatedAt };
		g.ids.push(p.id as string);
		if (p.updatedAt > g.at) g.at = p.updatedAt;
		byGroup.set(p.group, g);
	}
	const has = (direction: "in" | "out") =>
		labels.some((l) => l.direction === direction);
	const [purchases, bank, incoming] = await Promise.all([
		loadPurchasesByIds(userId, [
			...notes.map((n) => n.transactionId),
			...purposeRows.map((p) => p.id as string),
		]),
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
		purposes: purposes.map((p) => ({
			id: p.id as string,
			note: (p.note as string).trim(),
			updatedAt: p.updatedAt,
			purchase: byId.get(p.id as string) ?? null,
		})),
		groups: [...byGroup].map(([name, g]) => {
			const rows = g.ids.flatMap((id) => byId.get(id) ?? []);
			const { currency, total } = mainCurrency(rows);
			return {
				name,
				purchases: rows.map((r) => r.id),
				count: rows.length,
				total: currency ? total : null,
				currency,
				updatedAt: g.at,
			};
		}),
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
