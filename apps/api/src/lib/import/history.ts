// The user's stored purchases and the periods vouched for, for the habit
// summary (GET /api/import/summary, POST /api/bank/complete) and the habits
// the AI noticed.
import { db } from "@moosa/db";
import { bankPeriods } from "../bank/store";
import { sharesOf, yourPart } from "../money/splits";
import { FIXED_CATEGORIES } from "./normalise";
import { buildSummary } from "./summary";

/** The user's stored purchases with their flags, oldest first. */
export async function history(me: string) {
	const rows = await db.query.transactions.findMany({
		where: (t, { eq }) => eq(t.userId, me),
		orderBy: (t, { asc }) => asc(t.occurredAt),
	});
	const flags = rows.length
		? await db.query.transactionFlags.findMany({
				where: (f, { inArray }) =>
					inArray(
						f.transactionId,
						rows.map((r) => r.id),
					),
			})
		: [];
	const byId = new Map(flags.map((f) => [f.transactionId, f]));
	return rows.map((t) => {
		const f = byId.get(t.id);
		return {
			...t,
			dateOnly: f?.dateOnly ?? false,
			fixedCost:
				(f?.fixedCost ?? false) || FIXED_CATEGORIES.has(t.category ?? ""),
		};
	});
}

export async function spending(me: string) {
	return yourPart(await history(me), await sharesOf(me));
}

/** Statement periods and fetched bank periods: every day in them has data. */
export async function coveredPeriods(me: string) {
	const [runs, banks] = await Promise.all([
		db.query.importRuns.findMany({ where: (r, { eq }) => eq(r.userId, me) }),
		bankPeriods(me),
	]);
	return [
		...runs.flatMap((r) =>
			r.periodFrom && r.periodTo
				? [{ from: r.periodFrom, to: r.periodTo }]
				: [],
		),
		...banks,
	];
}

/** The habit summary over everything the user has. */
export async function userSummary(me: string) {
	const [rows, periods] = await Promise.all([spending(me), coveredPeriods(me)]);
	return buildSummary(rows, periods);
}
