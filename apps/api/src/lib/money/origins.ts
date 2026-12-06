import {
	and,
	db,
	eq,
	inArray,
	moneyIn,
	paymentOrigins,
	paymentPurposes,
	sql,
	transactionFlags,
	transactions,
} from "@moosa/db";
import type { PaymentSide } from "@moosa/shared";

export async function ownCategoryIds(
	userId: string,
	side: PaymentSide,
): Promise<Set<string>> {
	const rows = await db
		.select({
			transactionId: paymentPurposes.transactionId,
			moneyInId: paymentPurposes.moneyInId,
		})
		.from(paymentPurposes)
		.where(
			and(
				eq(paymentPurposes.userId, userId),
				sql`${paymentPurposes.category} is not null`,
			),
		);
	const ids = new Set<string>();
	for (const r of rows) {
		const id = side === "out" ? r.transactionId : r.moneyInId;
		if (id) ids.add(id);
	}
	return ids;
}

export async function saveOrigins(
	userId: string,
	side: PaymentSide,
	rows: { id: string; category: string | null; fixedCost?: boolean | null }[],
): Promise<void> {
	if (!rows.length) return;
	await db
		.insert(paymentOrigins)
		.values(
			rows.map((r) => ({
				userId,
				...(side === "out" ? { transactionId: r.id } : { moneyInId: r.id }),
				category: r.category,
				fixedCost: r.fixedCost ?? null,
			})),
		)
		.onConflictDoUpdate({
			target:
				side === "out"
					? paymentOrigins.transactionId
					: paymentOrigins.moneyInId,
			set: {
				fixedCost: sql`coalesce(${paymentOrigins.fixedCost}, excluded.fixed_cost)`,
			},
		});
}

export async function restoreOrigins(
	userId: string,
	side: PaymentSide,
	ids: string[],
): Promise<number> {
	if (!ids.length) return 0;
	const target =
		side === "out" ? paymentOrigins.transactionId : paymentOrigins.moneyInId;
	const origins = await db
		.select()
		.from(paymentOrigins)
		.where(and(eq(paymentOrigins.userId, userId), inArray(target, ids)));
	const byId = new Map(
		origins.map((o) => [side === "out" ? o.transactionId : o.moneyInId, o]),
	);
	let changed = 0;
	for (const id of ids) {
		const origin = byId.get(id);
		const category = origin?.category ?? null;
		if (side === "out") {
			const done = await db
				.update(transactions)
				.set({ category })
				.where(and(eq(transactions.id, id), eq(transactions.userId, userId)))
				.returning({ id: transactions.id });
			changed += done.length;
			if (origin?.fixedCost != null)
				await db
					.update(transactionFlags)
					.set({ fixedCost: origin.fixedCost })
					.where(eq(transactionFlags.transactionId, id));
		} else {
			const done = await db
				.update(moneyIn)
				.set({ category })
				.where(and(eq(moneyIn.id, id), eq(moneyIn.userId, userId)))
				.returning({ id: moneyIn.id });
			changed += done.length;
		}
	}
	await db
		.delete(paymentOrigins)
		.where(and(eq(paymentOrigins.userId, userId), inArray(target, ids)));
	return changed;
}
