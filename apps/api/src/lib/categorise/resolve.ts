import {
	and,
	db,
	eq,
	inArray,
	isNull,
	merchantAnswers,
	transactions,
} from "@moosa/db";
import { scrubDescription, tidyMerchant } from "../import/normalise";
import { labelsOf } from "../money/store";
import { brandAtWordStart } from "./brands";
import { isPersonRow, keyOf, looksLikePerson } from "./names";
import { type SharedAnswer, sharedDetails } from "./shared";

type Stored = { merchantName: string | null; merchantRaw: string };

export function resolveStored(
	row: Stored,
	shared: ReadonlyMap<string, string | null>,
): { category: string; why: "Known shop" } | null {
	const brand =
		brandAtWordStart(row.merchantRaw) ??
		(row.merchantName ? brandAtWordStart(row.merchantName) : null);
	const key = keyOf(row);
	const usesShared =
		key !== "unknown" && !looksLikePerson(row.merchantName ?? row.merchantRaw);
	const category =
		brand?.category ?? (usesShared ? shared.get(key) : undefined);
	return category ? { category, why: "Known shop" } : null;
}

export async function categoriseStored(userId: string): Promise<number> {
	const rows = await db
		.select({
			id: transactions.id,
			merchantName: transactions.merchantName,
			merchantRaw: transactions.merchantRaw,
			amount: transactions.amount,
		})
		.from(transactions)
		.where(
			and(
				eq(transactions.userId, userId),
				isNull(transactions.category),
				inArray(transactions.source, ["bank", "import"]),
			),
		);
	const [details, labels] = await Promise.all([
		sharedDetails([...new Set(rows.map(keyOf))]),
		labelsOf(userId),
	]);
	const shared = new Map([...details].map(([k, a]) => [k, a.category]));
	const moves = new Map<string, string[]>();
	const move = (category: string, id: string) =>
		moves.set(category, [...(moves.get(category) ?? []), id]);
	for (const row of rows) {
		const found = resolveStored(row, shared);
		if (found) {
			move(found.category, row.id);
			continue;
		}
		const key = keyOf(row);
		if (
			Number(row.amount) > 0 &&
			!labels.get(`out|${key}`)?.category &&
			!labels.get(`in|${key}`)?.category &&
			isPersonRow(row, details.get(key))
		)
			move("transfer", row.id);
	}
	let changed = 0;
	for (const [category, ids] of moves) {
		const done = await db
			.update(transactions)
			.set({ category })
			.where(and(inArray(transactions.id, ids), isNull(transactions.category)))
			.returning({ id: transactions.id });
		changed += done.length;
	}
	return changed;
}

export async function applyNames(userId: string): Promise<number> {
	const rows = await db
		.select({
			id: transactions.id,
			merchantName: transactions.merchantName,
			merchantRaw: transactions.merchantRaw,
			category: transactions.category,
		})
		.from(transactions)
		.where(
			and(
				eq(transactions.userId, userId),
				inArray(transactions.source, ["bank", "import"]),
			),
		);
	const open = rows.filter(
		(row) =>
			(row.merchantName === null ||
				row.merchantName === tidyMerchant(row.merchantRaw) ||
				row.merchantName === tidyMerchant(scrubDescription(row.merchantRaw))) &&
			row.category !== "saved" &&
			row.category !== "transfer" &&
			!isPersonRow(row),
	);
	const [details, labels] = await Promise.all([
		sharedDetails([...new Set(open.map(keyOf))]),
		labelsOf(userId),
	]);
	const renames = new Map<string, string[]>();
	const carried = new Map<string, SharedAnswer>();
	for (const row of open) {
		const key = keyOf(row);
		if (labels.has(`out|${key}`) || labels.has(`in|${key}`)) continue;
		const name =
			brandAtWordStart(row.merchantRaw)?.merchantName ?? details.get(key)?.name;
		if (!name || name === row.merchantName) continue;
		renames.set(name, [...(renames.get(name) ?? []), row.id]);
		const old = details.get(key);
		const next = keyOf({ merchantName: name, merchantRaw: row.merchantRaw });
		if (old && next !== key && !carried.has(next)) carried.set(next, old);
	}
	if (carried.size)
		await db
			.insert(merchantAnswers)
			.values([...carried].map(([key, answer]) => ({ key, ...answer })))
			.onConflictDoNothing();
	let changed = 0;
	for (const [merchantName, ids] of renames) {
		const done = await db
			.update(transactions)
			.set({ merchantName })
			.where(inArray(transactions.id, ids))
			.returning({ id: transactions.id });
		changed += done.length;
	}
	return changed;
}
