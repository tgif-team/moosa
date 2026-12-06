// Bank connections in the database. Nothing here logs bank data.
import {
	and,
	bankAccounts,
	bankConnections,
	bankEntries,
	db,
	eq,
	purchaseChecks,
	purchaseReflections,
	sql,
	transactionFlags,
	transactions,
} from "@moosa/db";
import type { BankConnection } from "@moosa/shared";
import { readAccountBalance } from "../balance/store";
import { applyNames, categoriseStored } from "../categorise/resolve";
import { fillSharedLater } from "../categorise/shared";
import { storedKeys } from "../import/dedupe";
import { merchantKey } from "../import/normalise";
import { localDay } from "../import/values";
import { applyLabels, storeIncomes } from "../money/store";
import { refreshLater } from "../moosa/refresh";
import { announceRecentPurchases } from "../moosa/speak";
import {
	type BankClient,
	BankFailure,
	type BankSetup,
	type EbSession,
	type Psu,
} from "./client";
import { type BankPurchase, hash, toIncomes, toPurchases } from "./map";
import { pauseTime } from "./time";

const HISTORY_DAYS = 89;
/** A refresh while the app is open only needs the last few days. */
const RECENT_DAYS = 7;
/** How far a booked entry's date may move from its pending one. */
const SETTLE_DAYS = 5;
/**
 * A purchase dated today that was not there this recently was made about now,
 * which is the only time of day a bank entry can give us.
 */
const JUST_NOW_MS = 30 * 60_000;
const CHUNK = 500;
const DAY_MS = 86_400_000;

type ConnectionRow = typeof bankConnections.$inferSelect;

const isExpired = (row: ConnectionRow, now: Date) =>
	row.expired || row.validUntil <= now;

const connectionRows = (userId: string) =>
	db.query.bankConnections.findMany({
		where: (c, { eq }) => eq(c.userId, userId),
		orderBy: (c, { asc }) => asc(c.createdAt),
	});

export const getConnection = (userId: string, id: string) =>
	db.query.bankConnections.findFirst({
		where: (c, { and, eq }) => and(eq(c.id, id), eq(c.userId, userId)),
	});

const accountsOf = (connectionId: string) =>
	db.query.bankAccounts.findMany({
		where: (a, { eq }) => eq(a.connectionId, connectionId),
		orderBy: (a, { asc }) => asc(a.identity),
	});

async function toWire(row: ConnectionRow, now: Date): Promise<BankConnection> {
	return {
		id: row.id,
		bank: row.bank,
		country: row.country,
		status: isExpired(row, now) ? "expired" : "active",
		validUntil: row.validUntil.toISOString(),
		lastSyncedAt: row.lastSyncedAt?.toISOString() ?? null,
		accounts: (await accountsOf(row.id)).map((a) => ({
			last4: a.last4,
			currency: a.currency,
		})),
		syncing: firstFetches.has(row.id),
	};
}

export async function listConnections(userId: string, now = new Date()) {
	const rows = await connectionRows(userId);
	return Promise.all(rows.map((r) => toWire(r, now)));
}

export async function connectionWire(
	userId: string,
	id: string,
	now = new Date(),
) {
	const row = await getConnection(userId, id);
	return row ? toWire(row, now) : null;
}

/** Stores a new login. Reconnecting a bank keeps its accounts and history. */
export async function saveSession(
	userId: string,
	bank: string,
	country: string,
	session: EbSession,
	setup: BankSetup = "default",
): Promise<ConnectionRow> {
	return db.transaction(async (tx) => {
		const login = {
			sessionId: session.session_id,
			validUntil: new Date(session.access.valid_until),
			expired: false,
			country,
			setup,
		};
		const [row] = await tx
			.insert(bankConnections)
			.values({ userId, bank, ...login })
			.onConflictDoUpdate({
				target: [bankConnections.userId, bankConnections.bank],
				set: login,
			})
			.returning();
		if (!row) throw new Error("bank connection insert failed");
		for (const account of session.accounts) {
			const iban = account.account_id?.iban ?? "";
			const identity = hash(
				`${iban || account.identification_hash || account.uid}|${account.currency ?? ""}`,
			);
			const values = {
				uid: account.uid,
				last4: iban.slice(-4),
				currency: account.currency ?? null,
				kind: account.cash_account_type ?? null,
			};
			await tx
				.insert(bankAccounts)
				.values({ connectionId: row.id, identity, ...values })
				.onConflictDoUpdate({
					target: [bankAccounts.connectionId, bankAccounts.identity],
					set: values,
				});
		}
		return row;
	});
}

const daysApart = (a: string, b: string) =>
	Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000;

const dayKey = (
	cents: number,
	currency: string,
	merchant: string,
	day: string,
) => `${cents}|${currency}|${merchant}|${day}`;

type Window = {
	/** First day the bank was asked about. */
	from: string;
	/** The previous successful sync, if any. */
	since: Date | null;
	now: Date;
};

/** New purchases saved, and ones we already had that were matched instead. */
export type SyncResult = { imported: number; linked: number };

/** Brings one account up to date. */
async function store(
	userId: string,
	connectionId: string,
	accountId: string,
	purchases: BankPurchase[],
	{ from, since, now }: Window,
): Promise<SyncResult> {
	return db.transaction(async (tx) => {
		// Two syncs of one connection must not both add the same entry.
		const [exists] = await tx
			.select({ id: bankConnections.id })
			.from(bankConnections)
			.where(eq(bankConnections.id, connectionId))
			.for("update");
		// Removed while the bank was answering ("Not my account"): keep nothing.
		if (!exists) return { imported: 0, linked: 0 };
		const known = await tx
			.select({
				refHash: bankEntries.refHash,
				pending: bankEntries.pending,
				owned: bankEntries.owned,
				balanceAfter: bankEntries.balanceAfter,
				row: transactions,
			})
			.from(bankEntries)
			.innerJoin(transactions, eq(transactions.id, bankEntries.transactionId))
			.where(eq(bankEntries.accountId, accountId));
		const byRef = new Map(known.map((k) => [k.refHash, k]));
		const entry = (refHash: string) =>
			and(
				eq(bankEntries.accountId, accountId),
				eq(bankEntries.refHash, refHash),
			);
		const seen = new Set<string>();
		const unmatched: BankPurchase[] = [];
		for (const p of purchases) {
			const k = byRef.get(p.refHash);
			if (!k) {
				unmatched.push(p);
				continue;
			}
			seen.add(k.refHash);
			if (
				k.pending !== p.pending ||
				(p.balanceAfter !== null && k.balanceAfter !== p.balanceAfter)
			)
				await tx
					.update(bankEntries)
					.set({
						pending: p.pending,
						...(p.balanceAfter !== null && { balanceAfter: p.balanceAfter }),
					})
					.where(entry(p.refHash));
		}
		// A pending entry usually comes back booked under another reference.
		// Keep the same transaction, with the time we first saw it.
		const added: BankPurchase[] = [];
		for (const p of unmatched) {
			const was = known.find(
				(k) =>
					k.pending &&
					!seen.has(k.refHash) &&
					k.row.currency === p.currency &&
					Math.round(Number(k.row.amount) * 100) === p.cents &&
					storedKeys(k.row).has(merchantKey(p)) &&
					daysApart(localDay(k.row.occurredAt), p.day) <= SETTLE_DAYS,
			);
			if (!was) {
				added.push(p);
				continue;
			}
			seen.add(was.refHash);
			await tx
				.update(bankEntries)
				.set({
					refHash: p.refHash,
					pending: p.pending,
					balanceAfter: p.balanceAfter,
				})
				.where(entry(was.refHash));
		}
		// A pending entry the bank no longer reports was cancelled or released.
		for (const k of known) {
			if (!k.pending || seen.has(k.refHash)) continue;
			if (localDay(k.row.occurredAt) < from) continue;
			if (k.owned)
				await tx.delete(transactions).where(eq(transactions.id, k.row.id));
			else await tx.delete(bankEntries).where(entry(k.refHash));
		}

		// Purchases from a statement or a notification that the bank now also
		// reports: link them instead of adding a second copy.
		const others = await tx
			.select()
			.from(transactions)
			.where(
				and(
					eq(transactions.userId, userId),
					sql`${transactions.source} not in ('bank', 'seed')`,
					sql`${transactions.id} not in (select ${bankEntries.transactionId} from ${bankEntries})`,
				),
			);
		const spare = new Map<string, string[]>();
		for (const o of others)
			for (const merchant of storedKeys(o)) {
				const key = dayKey(
					Math.round(Math.abs(Number(o.amount)) * 100),
					o.currency,
					merchant,
					localDay(o.occurredAt),
				);
				spare.set(key, [...(spare.get(key) ?? []), o.id]);
			}
		const taken = new Set<string>();

		const links: (typeof bankEntries.$inferInsert)[] = [];
		const fresh: BankPurchase[] = [];
		let linked = 0;
		for (const p of added) {
			const match = spare
				.get(dayKey(p.cents, p.currency, merchantKey(p), p.day))
				?.find((id) => !taken.has(id));
			if (match) {
				taken.add(match);
				linked++;
				links.push({
					accountId,
					refHash: p.refHash,
					transactionId: match,
					owned: false,
					pending: p.pending,
					balanceAfter: p.balanceAfter,
				});
			} else if (since && now.getTime() - since.getTime() <= JUST_NOW_MS) {
				const justNow = p.day === localDay(now);
				fresh.push(justNow ? { ...p, occurredAt: now, dateOnly: false } : p);
			} else fresh.push(p);
		}

		// A Pause the user continued from gives the exact moment.
		const pauses = fresh.length
			? await tx
					.select({
						total: purchaseChecks.total,
						at: purchaseReflections.createdAt,
					})
					.from(purchaseReflections)
					.innerJoin(
						purchaseChecks,
						eq(purchaseChecks.id, purchaseReflections.checkId),
					)
					.where(
						and(
							eq(purchaseReflections.userId, userId),
							eq(purchaseReflections.decision, "continued"),
						),
					)
			: [];
		if (pauses.length) {
			const stored = await tx
				.select({
					amount: transactions.amount,
					currency: transactions.currency,
					occurredAt: transactions.occurredAt,
				})
				.from(transactions)
				.where(eq(transactions.userId, userId));
			const all = [
				...fresh,
				...stored.map((t) => ({
					cents: Math.round(Math.abs(Number(t.amount)) * 100),
					currency: t.currency,
					day: localDay(t.occurredAt),
				})),
			];
			for (const [i, p] of fresh.entries()) {
				const at = pauseTime(p, pauses, all);
				if (at) fresh[i] = { ...p, occurredAt: at, dateOnly: false };
			}
		}

		for (let i = 0; i < fresh.length; i += CHUNK) {
			const batch = fresh.slice(i, i + CHUNK);
			const inserted = await tx
				.insert(transactions)
				.values(
					batch.map((p) => ({
						userId,
						amount: p.amount,
						currency: p.currency,
						merchantRaw: p.merchantRaw,
						merchantName: p.merchantName,
						category: p.category,
						occurredAt: p.occurredAt,
						source: "bank" as const,
					})),
				)
				.returning({ id: transactions.id });
			await tx.insert(transactionFlags).values(
				inserted.map((row, j) => ({
					transactionId: row.id,
					fixedCost: batch[j]?.fixedCost ?? false,
					dateOnly: batch[j]?.dateOnly ?? true,
				})),
			);
			links.push(
				...inserted.map((row, j) => ({
					accountId,
					refHash: batch[j]?.refHash as string,
					transactionId: row.id,
					owned: true,
					pending: batch[j]?.pending ?? false,
					balanceAfter: batch[j]?.balanceAfter ?? null,
				})),
			);
		}
		for (let i = 0; i < links.length; i += CHUNK)
			await tx.insert(bankEntries).values(links.slice(i, i + CHUNK));
		return { imported: fresh.length, linked };
	});
}

const inFlight = new Map<string, Promise<SyncResult>>();
/** Connections whose first fetch after a login is still running. */
const firstFetches = new Set<string>();

export function syncConnection(
	client: BankClient,
	row: ConnectionRow,
	{
		psu = null,
		now = new Date(),
		first = false,
	}: { psu?: Psu | null; now?: Date; first?: boolean } = {},
): Promise<SyncResult> {
	const running = inFlight.get(row.id);
	if (running) return running;
	const run = (async () => {
		const markExpired = () =>
			db
				.update(bankConnections)
				.set({ expired: true })
				.where(eq(bankConnections.id, row.id));
		if (isExpired(row, now)) {
			await markExpired();
			throw new BankFailure(
				"session_expired",
				"The bank connection expired. Please connect again.",
			);
		}
		await db
			.update(bankConnections)
			.set({ lastAttemptAt: now })
			.where(eq(bankConnections.id, row.id));
		// The first fetch after a (re)connect gets the whole history. Later, with
		// the user waiting, only recent days, but back to the last sync at least.
		const sinceLast = row.lastSyncedAt
			? Math.ceil((now.getTime() - row.lastSyncedAt.getTime()) / DAY_MS) + 1
			: HISTORY_DAYS;
		const days =
			first || !psu
				? HISTORY_DAYS
				: Math.min(HISTORY_DAYS, Math.max(RECENT_DAYS, sinceLast));
		const from = new Date(now.getTime() - days * DAY_MS)
			.toISOString()
			.slice(0, 10);
		// The covered period may only reach back past `from` when the last sync
		// joins this one; otherwise the days between were never fetched.
		const joins =
			row.lastSyncedAt !== null && localDay(row.lastSyncedAt) >= from;
		const total: SyncResult = { imported: 0, linked: 0 };
		try {
			for (const account of await accountsOf(row.id)) {
				const entries = await client.transactions(account.uid, from, psu);
				const done = await store(
					row.userId,
					row.id,
					account.id,
					toPurchases(entries),
					{ from, since: row.lastSyncedAt, now },
				);
				total.imported += done.imported;
				total.linked += done.linked;
				// #199: money in is kept beside purchases; it never moves the score.
				await storeIncomes(row.userId, account.id, toIncomes(entries)).catch(
					() => console.warn("[money] incomes not stored"),
				);
				// #307: the bank's own balance, read with every sync. A bank that
				// gives none (or fails) keeps the last one or the user's number.
				await readAccountBalance(client, row.userId, account.id, account.uid, {
					psu,
					now,
				});
			}
			// #199: the user's answers about people apply to new entries too.
			await applyLabels(row.userId).catch(() =>
				console.warn("[money] labels not applied"),
			);
			await categoriseStored(row.userId).catch(() =>
				console.warn("[categorise] stored shops not categorised"),
			);
			await applyNames(row.userId).catch(() =>
				console.warn("[categorise] stored shop names not applied"),
			);
		} catch (e) {
			if (e instanceof BankFailure && e.code === "session_expired")
				await markExpired();
			if (e instanceof BankFailure && e.code === "rate_limited")
				await db
					.update(bankConnections)
					.set({
						backoffUntil: new Date(now.getTime() + (psu ? 15 : 360) * 60_000),
					})
					.where(eq(bankConnections.id, row.id));
			if (total.imported > 0) {
				void announceRecentPurchases(row.userId, now);
				refreshLater(row.userId);
				fillSharedLater(row.userId);
			}
			throw e;
		}
		await db
			.update(bankConnections)
			.set({
				lastSyncedAt: now,
				fetchedFrom: joins
					? sql`least(${bankConnections.fetchedFrom}, ${from}::date)`
					: from,
			})
			.where(eq(bankConnections.id, row.id));
		if (total.imported > 0) {
			void announceRecentPurchases(row.userId, now);
			refreshLater(row.userId);
			fillSharedLater(row.userId);
		}
		return total;
	})().finally(() => {
		inFlight.delete(row.id);
		firstFetches.delete(row.id);
	});
	inFlight.set(row.id, run);
	if (first) firstFetches.add(row.id);
	return run;
}

/**
 * The days the user's bank connections were fetched for: each counts as a
 * day with data, like a statement's period (docs/SCORE.md "Head start").
 */
export async function bankPeriods(userId: string) {
	const rows = await connectionRows(userId);
	return rows.flatMap((r) =>
		r.fetchedFrom && r.lastSyncedAt
			? [{ from: r.fetchedFrom, to: localDay(r.lastSyncedAt) }]
			: [],
	);
}

/** Removes the connection and the purchases it added. */
export async function deleteConnection(client: BankClient, row: ConnectionRow) {
	// Revoke at the bank; an already dead session must not block the removal.
	await client.deleteSession(row.sessionId).catch(() => {});
	await db.transaction(async (tx) => {
		// Waits for a sync that is saving, so the purchases it adds are seen
		// below and removed too (they have no cascade from their bank entry).
		await tx
			.select({ id: bankConnections.id })
			.from(bankConnections)
			.where(eq(bankConnections.id, row.id))
			.for("update");
		await tx
			.delete(transactions)
			.where(
				and(
					eq(transactions.userId, row.userId),
					sql`${transactions.id} in (select ${bankEntries.transactionId} from ${bankEntries} join ${bankAccounts} on ${bankAccounts.id} = ${bankEntries.accountId} where ${bankAccounts.connectionId} = ${row.id} and ${bankEntries.owned})`,
				),
			);
		await tx.delete(bankConnections).where(eq(bankConnections.id, row.id));
	});
}

/**
 * Syncs the user's connections not asked for `everyMs`, waiting at most
 * `budgetMs`. Never throws; a slow bank finishes in the background.
 * `clientFor` gives the client of a connection's setup, or null to skip it.
 */
export async function refreshStaleBanks(
	userId: string,
	clientFor: (row: ConnectionRow) => BankClient | null,
	{
		psu,
		everyMs,
		budgetMs,
		now = new Date(),
	}: { psu: Psu | null; everyMs: number; budgetMs: number; now?: Date },
): Promise<void> {
	try {
		const stale = (await connectionRows(userId)).flatMap((row) => {
			if (isExpired(row, now)) return [];
			if (row.backoffUntil && row.backoffUntil > now) return [];
			const last = row.lastAttemptAt ?? row.lastSyncedAt;
			if (last && now.getTime() - last.getTime() < everyMs) return [];
			const client = clientFor(row);
			return client ? [{ row, client }] : [];
		});
		if (!stale.length) return;
		const work = Promise.allSettled(
			stale.map(({ row, client }) =>
				syncConnection(client, row, { psu, now }).catch((e) =>
					console.warn(
						`bank refresh failed for ${row.id}: ${e instanceof BankFailure ? e.code : "error"}`,
					),
				),
			),
		);
		let timer: NodeJS.Timeout | undefined;
		await Promise.race([
			work,
			new Promise((resolve) => {
				timer = setTimeout(resolve, budgetMs);
			}),
		]);
		clearTimeout(timer);
	} catch (e) {
		console.warn(
			`bank refresh skipped: ${e instanceof Error ? e.name : "error"}`,
		);
	}
}
