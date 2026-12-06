// Regular income from the user's history (#199): the same payer, a steady
// amount, on a steady rhythm. Pure; names never leave the phone and database.

const DAY_MS = 86_400_000;

export type Rhythm = "weekly" | "biweekly" | "monthly";

const BANDS: [Rhythm, number, number, number][] = [
	// rhythm, shortest gap, longest gap (days), payments per month
	["weekly", 6, 8, 52 / 12],
	["biweekly", 12, 16, 26 / 12],
	["monthly", 26, 35, 1],
];

/** Kinds of money in that are never a regular income. */
const NOT_INCOME = new Set([
	"refund",
	"interest",
	"own_account",
	"from_savings",
	"paid_back",
	"gift",
	"other_income",
]);

/** Kinds that the default budget is built from. A loan is not. */
export const BUDGET_KINDS = new Set([
	"salary",
	"allowance",
	"scholarship",
	"benefit",
]);

// Who pays tells what it is, when the user hasn't said (Hungarian first).
const PAYER_KINDS: [RegExp, string][] = [
	[/diakhitel/, "student_loan"],
	[/allamkincstar|csaladi potlek/, "benefit"],
	[/egyetem|university|foiskola|osztondij/, "scholarship"],
	[
		/\b(kft|zrt|nyrt|bt|kkt|ltd|gmbh|inc|llc|plc|nonprofit)\b|szovetkezet|iskolaszovetkezet|munkaber|\bber\b|salary|payroll/,
		"salary",
	],
];

export type IncomeRow = {
	id: string;
	payerKey: string;
	payerName: string | null;
	amount: string;
	currency: string;
	category: string | null;
	occurredAt: Date;
};

export type Stream = {
	key: string;
	name: string | null;
	currency: string;
	/** What it is: the user's or a rule's category, or a guess from the payer. */
	kind: string | null;
	/** True when the kind is Moosa's guess, not the user's answer or a word in the payment. */
	assumed: boolean;
	rhythm: Rhythm;
	/** The usual single payment, in cents. */
	typical: number;
	/** About how much a month, in cents. */
	monthly: number;
	count: number;
	last: Date;
	next: Date;
	ids: string[];
};

const fold = (s: string) =>
	s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

const median = (xs: number[]) => {
	const s = [...xs].sort((a, b) => a - b);
	const m = Math.floor(s.length / 2);
	return s.length % 2
		? (s[m] as number)
		: ((s[m - 1] as number) + (s[m] as number)) / 2;
};

function addMonth(at: Date): Date {
	const next = new Date(at);
	next.setUTCMonth(at.getUTCMonth() + 1);
	// 31 Jan + 1 month is 3 Mar in Date maths: keep it in February.
	if (next.getUTCDate() !== at.getUTCDate()) next.setUTCDate(0);
	return next;
}

export function guessKind(name: string | null): string | null {
	if (!name) return null;
	const text = fold(name);
	return PAYER_KINDS.find(([re]) => re.test(text))?.[1] ?? null;
}

/**
 * Payers who paid at least twice on one rhythm with a steady amount (within
 * 10%, or 25% for pay, which moves with hours and bonuses).
 */
export function detectStreams(rows: IncomeRow[]): Stream[] {
	const groups = new Map<string, IncomeRow[]>();
	for (const r of rows) {
		if (r.category && NOT_INCOME.has(r.category)) continue;
		const id = `${r.payerKey}|${r.currency}`;
		groups.set(id, [...(groups.get(id) ?? []), r]);
	}
	const streams: Stream[] = [];
	for (const list of groups.values()) {
		if (list.length < 2) continue;
		const sorted = [...list].sort(
			(a, b) => a.occurredAt.getTime() - b.occurredAt.getTime(),
		);
		const gaps = sorted
			.slice(1)
			.map(
				(r, i) =>
					(r.occurredAt.getTime() -
						(sorted[i] as IncomeRow).occurredAt.getTime()) /
					DAY_MS,
			);
		const band = BANDS.find(([, lo, hi]) =>
			gaps.every((g) => g >= lo && g <= hi),
		);
		if (!band) continue;
		const first = sorted[0] as IncomeRow;
		const last = sorted[sorted.length - 1] as IncomeRow;
		const said = sorted.find((r) => r.category)?.category ?? null;
		const guess = said ? null : guessKind(first.payerName);
		const kind = said ?? guess;
		const cents = sorted.map((r) =>
			Math.round(Math.abs(Number(r.amount)) * 100),
		);
		const typical = median(cents);
		const slack = kind === "salary" ? 0.25 : 0.1;
		if (!cents.every((c) => Math.abs(c - typical) <= typical * slack)) continue;
		const [rhythm, , , perMonth] = band;
		streams.push({
			key: first.payerKey,
			name: first.payerName,
			currency: first.currency,
			kind,
			assumed: guess !== null,
			rhythm,
			typical: Math.round(typical),
			monthly: Math.round(typical * perMonth),
			count: sorted.length,
			last: last.occurredAt,
			// Monthly pay comes on the same day of the month; others by the gap.
			next:
				rhythm === "monthly"
					? addMonth(last.occurredAt)
					: new Date(
							last.occurredAt.getTime() + Math.round(median(gaps)) * DAY_MS,
						),
			ids: sorted.map((r) => r.id),
		});
	}
	return streams.sort((a, b) => b.monthly - a.monthly);
}

export type Budget = {
	currency: string;
	/** Regular income a month, in cents. */
	income: number;
	/** Rent and bills a month, in cents. */
	fixed: number;
	/** What's left for everything else, rounded to 1 000; null when not positive. */
	budget: number | null;
	/** The soonest expected payday of a budget stream. */
	payday: Date | null;
};

/** Default budget: regular income (not loans) minus rent and bills. */
export function defaultBudget(
	streams: Stream[],
	fixedMonthly: { cents: number; currency: string | null },
): Budget | null {
	const counted = streams.filter((s) => s.kind && BUDGET_KINDS.has(s.kind));
	const main = counted[0];
	if (!main) return null;
	const same = counted.filter((s) => s.currency === main.currency);
	const income = same.reduce((sum, s) => sum + s.monthly, 0);
	const fixed =
		fixedMonthly.currency === main.currency ? fixedMonthly.cents : 0;
	const left = Math.floor((income - fixed) / 100_000) * 100_000;
	const payday = same
		.map((s) => s.next)
		.sort((a, b) => a.getTime() - b.getTime())[0];
	return {
		currency: main.currency,
		income,
		fixed,
		budget: left > 0 ? left : null,
		payday: payday ?? null,
	};
}
