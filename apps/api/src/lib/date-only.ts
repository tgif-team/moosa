import { db } from "@moosa/db";

/** Which of these transactions have only a real date, not a time. */
export async function dateOnlyIds(ids: string[]): Promise<Set<string>> {
	if (!ids.length) return new Set();
	const rows = await db.query.transactionFlags.findMany({
		columns: { transactionId: true },
		where: (f, { and, eq, inArray }) =>
			and(inArray(f.transactionId, ids), eq(f.dateOnly, true)),
	});
	return new Set(rows.map((r) => r.transactionId));
}
