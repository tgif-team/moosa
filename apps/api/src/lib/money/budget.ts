// The month's money picture (#199): a default budget from regular income,
// unless the user set their own. Context only; the score doesn't read it.
import { budgets, db, eq } from "@moosa/db";
import type { Budget } from "@moosa/shared";
import { spending } from "../import/history";
import { buildSummary } from "../import/summary";
import { localDay } from "../import/values";
import {
	defaultBudget,
	detectStreams,
	type IncomeRow,
	type Stream,
} from "./recurring";
import { labelsOf } from "./store";

const money = (cents: number, currency: string) => ({
	amount: (Math.round(cents) / 100).toFixed(2),
	currency,
});

export const incomeRows = (userId: string): Promise<IncomeRow[]> =>
	db.query.moneyIn.findMany({
		columns: {
			id: true,
			payerKey: true,
			payerName: true,
			amount: true,
			currency: true,
			category: true,
			occurredAt: true,
		},
		where: (m, { eq }) => eq(m.userId, userId),
	});

/** The next payday on or after `now`, stepping a stream forward by its rhythm. */
function nextPayday(s: Stream, now: Date): Date | null {
	const step = s.next.getTime() - s.last.getTime();
	if (step <= 0) return null;
	let at = s.next.getTime();
	// A payer missing for two rhythms has probably stopped.
	if (now.getTime() - at > step) return null;
	while (at < now.getTime()) at += step;
	return new Date(at);
}

export async function budgetFor(
	userId: string,
	now = new Date(),
): Promise<Budget> {
	const [rows, purchases, own, labels] = await Promise.all([
		incomeRows(userId),
		spending(userId),
		db.query.budgets.findFirst({ where: (b, { eq }) => eq(b.userId, userId) }),
		labelsOf(userId),
	]);
	const streams = detectStreams(rows);
	// "Not spending" (paying back, own money) is left out of the score like a
	// bill, but it is not a bill: it must not lower the budget.
	const summary = buildSummary(
		purchases.filter(
			(p) => p.category !== "transfer" && p.category !== "saved",
		),
		[],
	);
	const fixedCurrency = summary.currency;
	const auto = defaultBudget(streams, {
		cents: (summary.fixedCosts.monthly ?? 0) * 100,
		currency: fixedCurrency,
	});
	const currency = own?.currency ?? auto?.currency ?? fixedCurrency ?? "HUF";
	const today = localDay(now);
	const monthStart = `${today.slice(0, 8)}01`;
	const spentCents = purchases
		.filter(
			(p) =>
				!p.fixedCost &&
				p.currency === currency &&
				localDay(p.occurredAt) >= monthStart &&
				localDay(p.occurredAt) <= today,
		)
		.reduce((sum, p) => sum + Math.round(Math.abs(Number(p.amount)) * 100), 0);
	const year = Number(today.slice(0, 4));
	const month = Number(today.slice(5, 7));
	const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
	const daysLeft = lastDay - Number(today.slice(8, 10));
	const paydays = streams
		.filter((s) => s.currency === currency)
		.map((s) => nextPayday(s, now))
		.filter((d): d is Date => d !== null)
		.sort((a, b) => a.getTime() - b.getTime());
	const monthly = own
		? money(Number(own.amount) * 100, own.currency)
		: auto?.budget
			? money(auto.budget, auto.currency)
			: null;
	return {
		source: own ? "yours" : monthly ? "income" : null,
		monthly,
		income: auto ? money(auto.income, auto.currency) : null,
		fixed: auto?.fixed ? money(auto.fixed, auto.currency) : null,
		spent: purchases.length ? money(spentCents, currency) : null,
		daysLeft,
		payday: paydays[0]?.toISOString() ?? null,
		streams: streams.map((s) => ({
			key: s.key,
			name: s.name,
			kind: s.kind,
			// Moosa's guess unless the user answered about this payer.
			assumed: s.kind !== null && !labels.get(`in|${s.key}`)?.category,
			rhythm: s.rhythm,
			typical: money(s.typical, s.currency),
			count: s.count,
			next: (nextPayday(s, now) ?? s.next).toISOString(),
		})),
	};
}

export async function setBudget(
	userId: string,
	amount: number | null,
	currency: string,
	now = new Date(),
) {
	if (amount === null) {
		await db.delete(budgets).where(eq(budgets.userId, userId));
		return;
	}
	const values = { amount: amount.toFixed(2), currency, updatedAt: now };
	await db
		.insert(budgets)
		.values({ userId, ...values })
		.onConflictDoUpdate({ target: budgets.userId, set: values });
}

/** For an AI: the month in numbers, never a payer's name. */
export function budgetForAi(b: Budget) {
	if (!b.monthly && !b.income) return null;
	return {
		budgetPerMonth: b.monthly,
		budgetSetBy:
			b.source === "yours"
				? "the user"
				: "Moosa, from regular income minus rent and bills",
		regularIncomePerMonth: b.income,
		spentThisMonthNoBills: b.spent,
		leftThisMonth:
			b.monthly && b.spent && b.monthly.currency === b.spent.currency
				? money(
						Math.round(Number(b.monthly.amount) * 100) -
							Math.round(Number(b.spent.amount) * 100),
						b.monthly.currency,
					)
				: b.monthly,
		daysLeftInMonth: b.daysLeft,
		nextPayday: b.payday?.slice(0, 10) ?? null,
		incomeKinds: b.streams.map((s) => s.kind ?? "unknown"),
	};
}
