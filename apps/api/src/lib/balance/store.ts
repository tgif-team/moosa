// The live balance (#270): reads and writes. The user types it once (or the
// bank gives it), and every transaction Moosa sees after that moves it.
// A bank's own balance wins over a typed one whenever there is one.
import {
	and,
	balanceAnchors,
	bankAccounts,
	bankConnections,
	db,
	desc,
	eq,
	moneyIn,
	sql,
	transactions,
} from "@moosa/db";
import {
	BALANCE_CHECK_DAYS,
	type Balance,
	type BalanceAccount,
	type SignedMoney,
} from "@moosa/shared";
import type { BankClient, EbBalance, Psu } from "../bank/client";
import { ratesInto } from "./fx";
import {
	type Cents,
	convert,
	fromCents,
	liveFrom,
	type Movement,
	type Rates,
	toCents,
} from "./math";

const DAY_MS = 86_400_000;

export const signed = (cents: Cents, currency: string): SignedMoney => ({
	amount: fromCents(cents),
	currency,
});

/**
 * Money that moved the account after `at`, per currency: purchases (cash
 * left out) as negative, money in as positive. After a bank's balance, what
 * came from that bank is already in it: only what Moosa saw first (a
 * notification) moves it until the bank is read again.
 */
export async function movementsSince(
	userId: string,
	at: Date,
	{ bankRead = false }: { bankRead?: boolean } = {},
): Promise<Movement[]> {
	const sources = bankRead
		? sql`${transactions.source} in ('notification', 'injected')`
		: sql`${transactions.source} <> 'manual'`;
	const [outs, ins] = await Promise.all([
		db
			.select({
				currency: transactions.currency,
				total: sql<string>`coalesce(sum(abs(${transactions.amount})), 0)`,
			})
			.from(transactions)
			.where(
				and(
					eq(transactions.userId, userId),
					sql`${transactions.occurredAt} > ${at}`,
					sources,
				),
			)
			.groupBy(transactions.currency),
		db
			.select({
				currency: moneyIn.currency,
				total: sql<string>`coalesce(sum(abs(${moneyIn.amount})), 0)`,
			})
			.from(moneyIn)
			.where(
				and(
					eq(moneyIn.userId, userId),
					sql`${moneyIn.occurredAt} > ${at}`,
					// Money in only ever comes from a bank or a statement.
					bankRead ? sql`false` : sql`true`,
				),
			)
			.groupBy(moneyIn.currency),
	]);
	return [
		...outs.map((o) => ({ cents: -toCents(o.total), currency: o.currency })),
		...ins.map((i) => ({ cents: toCents(i.total), currency: i.currency })),
	];
}

type Anchor = {
	cents: Cents;
	currency: string;
	at: Date;
	source: "you" | "bank";
	accounts: { id: string; label: string; cents: Cents; currency: string }[];
};

/**
 * Account types whose money isn't for spending (#307): savings, a loan, a
 * credit card's limit. They are left out of the live balance. Current
 * accounts and accounts whose bank didn't say count.
 */
const NOT_SPENDING = new Set(["SVGS", "LOAN", "CARD"]);
export const countsForBalance = (kind: string | null) =>
	!NOT_SPENDING.has((kind ?? "").toUpperCase());

/** Bank balances of live connections' spending accounts, newest read per account. */
async function bankAnchors(userId: string, now: Date) {
	const rows = await db
		.select({
			accountId: bankAccounts.id,
			kind: bankAccounts.kind,
			amount: balanceAnchors.amount,
			currency: balanceAnchors.currency,
			at: balanceAnchors.at,
			bank: bankConnections.bank,
			last4: bankAccounts.last4,
		})
		.from(balanceAnchors)
		.innerJoin(bankAccounts, eq(bankAccounts.id, balanceAnchors.accountId))
		.innerJoin(
			bankConnections,
			eq(bankConnections.id, bankAccounts.connectionId),
		)
		.where(
			and(
				eq(balanceAnchors.userId, userId),
				eq(balanceAnchors.source, "bank"),
				eq(bankConnections.expired, false),
				sql`${bankConnections.validUntil} > ${now}`,
			),
		);
	return rows.filter((r) => countsForBalance(r.kind));
}

const yourAnchor = (userId: string) =>
	db.query.balanceAnchors.findFirst({
		where: (b, { and, eq }) => and(eq(b.userId, userId), eq(b.source, "you")),
		orderBy: (b) => [desc(b.at)],
	});

/** The anchor the live balance starts from, or null when there is none yet. */
async function anchorOf(
	userId: string,
	now: Date,
): Promise<{ anchor: Anchor; rate: Rates; partial: boolean } | null> {
	const [banks, yours] = await Promise.all([
		bankAnchors(userId, now),
		yourAnchor(userId),
	]);
	// The newer one wins: the bank's read, or a number the user typed after
	// it (until the bank is read again).
	const bankAt = Math.max(...banks.map((b) => b.at.getTime()));
	if (banks.length > 0 && !(yours && yours.at.getTime() > bankAt)) {
		const home =
			banks.find((b) => b.currency === "HUF")?.currency ??
			(banks[0]?.currency as string);
		const rate = await ratesInto(
			home,
			banks.map((b) => b.currency),
		);
		let cents = 0;
		let partial = false;
		for (const b of banks) {
			const c = convert(toCents(b.amount), b.currency, home, rate);
			if (c === null) partial = true;
			else cents += c;
		}
		const at = new Date(Math.min(...banks.map((b) => b.at.getTime())));
		return {
			anchor: {
				cents,
				currency: home,
				at,
				source: "bank",
				accounts: banks.map((b) => ({
					id: b.accountId,
					label: `${b.bank}${b.last4 ? ` ••${b.last4}` : ""}${b.currency !== home ? ` ${b.currency}` : ""}`,
					cents: toCents(b.amount),
					currency: b.currency,
				})),
			},
			rate,
			partial,
		};
	}
	if (!yours) return null;
	return {
		anchor: {
			cents: toCents(yours.amount),
			currency: yours.currency,
			at: yours.at,
			source: "you",
			accounts: [],
		},
		rate: (c) => (c === yours.currency ? 1 : null),
		partial: false,
	};
}

export type Live = {
	cents: Cents;
	currency: string;
	rate: Rates;
	balance: Balance;
	/** The bank accounts summed into it (#307); empty for the user's number. */
	accountIds: string[];
};

/** The balance now, with what the screen needs to show it. Null: not known. */
export async function liveBalance(
	userId: string,
	now = new Date(),
): Promise<Live | null> {
	const found = await anchorOf(userId, now);
	if (!found) return null;
	const { anchor } = found;
	const since = await movementsSince(userId, anchor.at, {
		bankRead: anchor.source === "bank",
	});
	const rate =
		anchor.source === "you"
			? await ratesInto(
					anchor.currency,
					since.map((m) => m.currency),
				)
			: found.rate;
	const live = liveFrom(anchor, since, rate);
	const accounts: BalanceAccount[] = anchor.accounts.map((a) => {
		const c =
			a.currency === anchor.currency
				? null
				: convert(a.cents, a.currency, anchor.currency, rate);
		return {
			label: a.label,
			money: signed(a.cents, a.currency),
			converted: c === null ? null : signed(c, anchor.currency),
		};
	});
	return {
		cents: live.cents,
		currency: anchor.currency,
		rate,
		accountIds: anchor.accounts.map((a) => a.id),
		balance: {
			money: signed(live.cents, anchor.currency),
			source: anchor.source,
			asOf: anchor.at.toISOString(),
			checkDue:
				anchor.source === "you" &&
				now.getTime() - anchor.at.getTime() > BALANCE_CHECK_DAYS * DAY_MS,
			accounts,
			partial: found.partial || live.partial,
		},
	};
}

export const NO_BALANCE: Balance = {
	money: null,
	source: null,
	asOf: null,
	checkDue: false,
	accounts: [],
	partial: false,
};

export async function balanceFor(userId: string, now = new Date()) {
	return (await liveBalance(userId, now))?.balance ?? NO_BALANCE;
}

/**
 * The user says what they have. Moosa's own count just before is kept beside
 * it, so the drift is visible when Moosa is learning to count right.
 */
export async function setBalance(
	userId: string,
	amount: number,
	currency: string | undefined,
	now = new Date(),
): Promise<Balance> {
	const before = await liveBalance(userId, now);
	const cur = currency ?? before?.currency ?? "HUF";
	await db.insert(balanceAnchors).values({
		userId,
		source: "you",
		amount: fromCents(toCents(amount)),
		currency: cur,
		at: now,
		counted: before && before.currency === cur ? fromCents(before.cents) : null,
	});
	return balanceFor(userId, now);
}

/** Forget every balance the user typed (Settings: "Remove my balance"). */
export async function clearBalance(userId: string) {
	await db
		.delete(balanceAnchors)
		.where(
			and(eq(balanceAnchors.userId, userId), eq(balanceAnchors.source, "you")),
		);
}

// The bank's balance types, most like what the bank's own app shows first.
const PREFERRED = ["ITAV", "XPCD", "ITBD", "CLAV", "CLBD", "OPAV", "OPBD"];

/** The one balance to use from what an account reports. */
export function pickBalance(list: EbBalance[]): EbBalance | null {
	for (const type of PREFERRED) {
		const hit = list.find((b) => b.balance_type === type);
		if (hit) return hit;
	}
	return list[0] ?? null;
}

const lastRead = new Map<string, number>();
/** With the user present: once a minute. Otherwise four times a day. */
const PRESENT_EVERY_MS = 60_000;
const BACKGROUND_EVERY_MS = 6 * 3_600_000;

/**
 * Read each connected account's balance from the bank and keep it as that
 * account's anchor. Failures keep the last one: a balance a few hours old,
 * moved by the purchases since, is still right.
 */
export async function refreshBankBalances(
	userId: string,
	clientFor: (row: { setup: string }) => BankClient | null,
	{ psu = null, now = new Date() }: { psu?: Psu | null; now?: Date } = {},
): Promise<void> {
	const every = psu ? PRESENT_EVERY_MS : BACKGROUND_EVERY_MS;
	const last = lastRead.get(userId) ?? 0;
	if (now.getTime() - last < every) return;
	lastRead.set(userId, now.getTime());
	const rows = await db.query.bankConnections.findMany({
		where: (c, { eq }) => eq(c.userId, userId),
	});
	for (const row of rows) {
		if (row.expired || row.validUntil <= now) continue;
		if (row.backoffUntil && row.backoffUntil > now && !psu) continue;
		const client = clientFor(row);
		if (!client) continue;
		const accounts = await db.query.bankAccounts.findMany({
			where: (a, { eq }) => eq(a.connectionId, row.id),
		});
		for (const account of accounts)
			await readAccountBalance(client, userId, account.id, account.uid, {
				psu,
				now,
			});
	}
}

/**
 * Ask the bank for one account's balance and keep it as that account's
 * anchor (#307: on every sync too). Never throws: a bank that gives no
 * balance, or fails, keeps the last one, or the user's own number.
 */
export async function readAccountBalance(
	client: BankClient,
	userId: string,
	accountId: string,
	accountUid: string,
	{ psu = null, now = new Date() }: { psu?: Psu | null; now?: Date } = {},
): Promise<boolean> {
	try {
		if (typeof client.balances !== "function") return false;
		const list = await client.balances(accountUid, psu);
		const pick = pickBalance(list ?? []);
		const cents = pick ? toCents(pick.balance_amount.amount) : Number.NaN;
		if (!pick || !Number.isFinite(cents)) return false;
		const values = {
			userId,
			source: "bank" as const,
			accountId,
			amount: fromCents(cents),
			currency: pick.balance_amount.currency,
			// Movements after this moment are added on top of it.
			at: now,
		};
		await db
			.insert(balanceAnchors)
			.values(values)
			.onConflictDoUpdate({
				target: balanceAnchors.accountId,
				set: { amount: values.amount, currency: values.currency, at: now },
			});
		// A sync just read it: the screen opening next needn't ask again.
		if (psu) lastRead.set(userId, now.getTime());
		return true;
	} catch {
		console.warn("[balance] bank balance not read");
		return false;
	}
}

/** For tests: read the bank again on the next call. */
export const forgetBankReads = () => lastRead.clear();

/**
 * For an AI (#262, #268): the balance as a number only, never an account or
 * a bank's name. The caller checks the user's AI setting first.
 */
export async function balanceForAi(userId: string, now = new Date()) {
	const live = await liveBalance(userId, now);
	if (!live) return null;
	return {
		balance: live.balance.money,
		from: live.balance.source === "bank" ? "the bank" : "the user, counted on",
		asOf: live.balance.asOf?.slice(0, 10) ?? null,
	};
}
