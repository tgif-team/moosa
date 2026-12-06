import { and, db, eq, inArray, isNull, transactions } from "@moosa/db";
import { brandAtWordStart } from "./brands";
import { keyOf, looksLikePerson } from "./names";
import { sharedAnswers } from "./shared";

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
		})
		.from(transactions)
		.where(
			and(
				eq(transactions.userId, userId),
				isNull(transactions.category),
				inArray(transactions.source, ["bank", "import"]),
			),
		);
	const shared = await sharedAnswers([...new Set(rows.map(keyOf))]);
	const moves = new Map<string, string[]>();
	for (const row of rows) {
		const found = resolveStored(row, shared);
		if (found)
			moves.set(found.category, [...(moves.get(found.category) ?? []), row.id]);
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
