// Safe to spend per day until payday (#270, D11): the live balance, minus the
// bills still due before payday, minus what saving goals set aside for those
// days, spread over the days left. Shown on Goals and Today.
import { and, db, eq, sql, transactionFlags, transactions } from "@moosa/db";
import type { SafeToSpend } from "@moosa/shared";
import { keyOf } from "../categorise/names";
import { localDay } from "../import/values";
import { budgetFor } from "../money/budget";
import { addDays } from "../score/util";
import { type Cents, daysUntil, safePerDay, toCents } from "./math";
import { liveBalance, signed } from "./store";

/** Categories that are bills: they come back each month at about the same time. */
const BILLS = new Set([
	"rent",
	"utilities",
	"phone",
	"insurance",
	"subscription",
]);

export type Paid = {
	key: string;
	name: string;
	date: string;
	cents: Cents;
	currency: string;
};

/** The same day of the next month, kept inside a short month (31 Jan → 28 Feb). */
export function nextMonthSameDay(date: string): string {
	const y = Number(date.slice(0, 4));
	const m = Number(date.slice(5, 7));
	const d = Number(date.slice(8, 10));
	const ny = m === 12 ? y + 1 : y;
	const nm = m === 12 ? 1 : m + 1;
	const last = new Date(Date.UTC(ny, nm, 0)).getUTCDate();
	return `${ny}-${String(nm).padStart(2, "0")}-${String(Math.min(d, last)).padStart(2, "0")}`;
}

/**
 * Bills paid in the last two months that are due again after today and on
 * or before `until`, and not paid yet this time: one per shop, its last amount.
 */
export function billsDue(
	paid: Paid[],
	today: string,
	until: string,
): { name: string; date: string; cents: Cents; currency: string }[] {
	const latest = new Map<string, Paid>();
	for (const p of paid) {
		const seen = latest.get(p.key);
		if (!seen || p.date > seen.date) latest.set(p.key, p);
	}
	const out: { name: string; date: string; cents: Cents; currency: string }[] =
		[];
	for (const p of latest.values()) {
		// Paid in the last three weeks: this month's is done already.
		if (p.date > addDays(today, -21)) continue;
		const next = nextMonthSameDay(p.date);
		if (next > today && next <= until)
			out.push({
				name: p.name,
				date: next,
				cents: p.cents,
				currency: p.currency,
			});
	}
	return out.sort((a, b) => a.date.localeCompare(b.date));
}

async function billsPaid(userId: string, now: Date): Promise<Paid[]> {
	const rows = await db
		.select({
			amount: transactions.amount,
			currency: transactions.currency,
			merchantRaw: transactions.merchantRaw,
			merchantName: transactions.merchantName,
			category: transactions.category,
			occurredAt: transactions.occurredAt,
			fixedCost: transactionFlags.fixedCost,
		})
		.from(transactions)
		.leftJoin(
			transactionFlags,
			eq(transactionFlags.transactionId, transactions.id),
		)
		.where(
			and(
				eq(transactions.userId, userId),
				sql`${transactions.occurredAt} > ${new Date(now.getTime() - 62 * 86_400_000)}`,
			),
		);
	return rows
		.filter(
			(r) =>
				r.category !== "transfer" &&
				r.category !== "saved" &&
				(BILLS.has(r.category ?? "") || r.fixedCost === true),
		)
		.map((r) => ({
			key: keyOf(r),
			name: r.merchantName ?? r.merchantRaw,
			date: localDay(r.occurredAt),
			cents: Math.abs(toCents(r.amount)),
			currency: r.currency,
		}));
}

/** What saving goals ask of these days: the target spread to its date. */
async function savingFor(
	userId: string,
	today: string,
	days: number,
	currency: string,
): Promise<Cents> {
	const rows = await db.query.goals.findMany({
		where: (g, { and, eq }) =>
			and(eq(g.userId, userId), eq(g.type, "save_toward")),
	});
	let total = 0;
	for (const g of rows) {
		const d = g.details as {
			target?: { amount: string; currency: string };
			by?: string;
		};
		if (!d.target || !d.by || d.by <= today) continue;
		if (d.target.currency !== currency) continue;
		const perDay = toCents(d.target.amount) / daysUntil(today, d.by);
		total += Math.round(perDay * Math.min(days, daysUntil(today, d.by)));
	}
	return total;
}

const endOfMonth = (today: string) => {
	const y = Number(today.slice(0, 4));
	const m = Number(today.slice(5, 7));
	const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
	return `${today.slice(0, 8)}${String(last).padStart(2, "0")}`;
};

export async function safeToSpend(
	userId: string,
	now = new Date(),
): Promise<SafeToSpend> {
	const today = localDay(now);
	const [live, budget, paid] = await Promise.all([
		liveBalance(userId, now),
		budgetFor(userId, now),
		billsPaid(userId, now),
	]);
	const paydayDay = budget.payday ? localDay(new Date(budget.payday)) : null;
	const untilDay =
		paydayDay && paydayDay > today ? paydayDay : endOfMonth(today);
	// Spending days left: today counts, payday itself does not.
	const days =
		untilDay === paydayDay
			? daysUntil(today, untilDay)
			: daysUntil(today, untilDay) + 1;
	const until = new Date(`${untilDay}T00:00:00Z`).toISOString();
	const base = { days, until, untilPayday: untilDay === paydayDay };
	if (!live) return { ...base, perDay: null, left: null, parts: [] };
	const cur = live.currency;
	const due = billsDue(paid, today, untilDay).filter((b) => b.currency === cur);
	const bills = due.reduce((s, b) => s + b.cents, 0);
	const saving = await savingFor(userId, today, days, cur);
	const { left, perDay } = safePerDay({
		balance: live.cents,
		bills,
		saving,
		days,
	});
	const parts = [{ label: "Your balance", money: signed(live.cents, cur) }];
	for (const b of due)
		parts.push({ label: b.name, money: signed(-b.cents, cur) });
	if (saving > 0)
		parts.push({ label: "Set aside for saving", money: signed(-saving, cur) });
	return {
		...base,
		perDay: signed(perDay, cur),
		left: signed(left, cur),
		parts,
	};
}
