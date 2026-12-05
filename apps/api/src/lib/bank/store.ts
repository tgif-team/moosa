// Bank connections in the database. Nothing here logs bank data.
import {
	and,
	bankAccounts,
	bankConnections,
	bankEntries,
	db,
	eq,
	sql,
	transactionFlags,
	transactions,
} from "@moosa/db";
import type { BankConnection } from "@moosa/shared";
import { merchantKey, tidyMerchant } from "../import/normalise";
import { localDay } from "../import/values";
import { cleanMerchant } from "../notification";
import { type BankClient, BankFailure, type EbSession } from "./client";
import { type BankPurchase, hash, toPurchases } from "./map";

const HISTORY_DAYS = 89;
/** Banks may limit unattended access to a few times a day. */
const STALE_AFTER_MS = 6 * 3_600_000;
const CHUNK = 500;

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
): Promise<ConnectionRow> {
	return db.transaction(async (tx) => {
		const login = {
			sessionId: session.session_id,
			validUntil: new Date(session.access.valid_until),
			expired: false,
			country,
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

const dayKey = (
	cents: number,
	currency: string,
	merchant: string,
	day: string,
) => `${cents}|${currency}|${merchant}|${day}`;

/** Inserts what is new for one account. Returns how many purchases were added. */
async function store(
	userId: string,
	connectionId: string,
	accountId: string,
	purchases: BankPurchase[],
): Promise<number> {
	return db.transaction(async (tx) => {
		// Two syncs of one connection must not both add the same entry.
		await tx
			.select({ id: bankConnections.id })
			.from(bankConnections)
			.where(eq(bankConnections.id, connectionId))
			.for("update");
		const known = await tx
			.select({ refHash: bankEntries.refHash })
			.from(bankEntries)
			.where(eq(bankEntries.accountId, accountId));
		const done = new Set(known.map((k) => k.refHash));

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
		for (const o of others) {
			const merchantName =
				o.merchantName ??
				cleanMerchant(o.merchantRaw).merchantName ??
				tidyMerchant(o.merchantRaw);
			const key = dayKey(
				Math.round(Math.abs(Number(o.amount)) * 100),
				o.currency,
				merchantKey({ merchantName, merchantRaw: o.merchantRaw }),
				localDay(o.occurredAt),
			);
			spare.set(key, [...(spare.get(key) ?? []), o.id]);
		}

		const links: (typeof bankEntries.$inferInsert)[] = [];
		const fresh: BankPurchase[] = [];
		for (const p of purchases) {
			if (done.has(p.refHash)) continue;
			const match = spare
				.get(dayKey(p.cents, p.currency, merchantKey(p), p.day))
				?.shift();
			if (match)
				links.push({
					accountId,
					refHash: p.refHash,
					transactionId: match,
					owned: false,
				});
			else fresh.push(p);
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
				})),
			);
		}
		for (let i = 0; i < links.length; i += CHUNK)
			await tx.insert(bankEntries).values(links.slice(i, i + CHUNK));
		return fresh.length;
	});
}

const inFlight = new Map<string, Promise<number>>();

export function syncConnection(
	client: BankClient,
	row: ConnectionRow,
	now = new Date(),
): Promise<number> {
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
		const from = new Date(now.getTime() - HISTORY_DAYS * 86_400_000)
			.toISOString()
			.slice(0, 10);
		let added = 0;
		try {
			for (const account of await accountsOf(row.id)) {
				const entries = await client.transactions(account.uid, from);
				added += await store(
					row.userId,
					row.id,
					account.id,
					toPurchases(entries),
				);
			}
		} catch (e) {
			if (e instanceof BankFailure && e.code === "session_expired")
				await markExpired();
			throw e;
		}
		await db
			.update(bankConnections)
			.set({ lastSyncedAt: now })
			.where(eq(bankConnections.id, row.id));
		return added;
	})().finally(() => inFlight.delete(row.id));
	inFlight.set(row.id, run);
	return run;
}

/** Removes the connection and the purchases it added. */
export async function deleteConnection(client: BankClient, row: ConnectionRow) {
	// Revoke at the bank; an already dead session must not block the removal.
	await client.deleteSession(row.sessionId).catch(() => {});
	await db.transaction(async (tx) => {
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
 * Syncs the user's stale connections before a review, waiting at most
 * `budgetMs`. Never throws; a slow bank finishes in the background.
 */
export async function refreshStaleBanks(
	userId: string,
	client: BankClient,
	{ budgetMs = 3000, now = new Date() } = {},
): Promise<void> {
	try {
		const stale = (await connectionRows(userId)).filter((row) => {
			if (isExpired(row, now)) return false;
			const last = row.lastAttemptAt ?? row.lastSyncedAt;
			return !last || now.getTime() - last.getTime() >= STALE_AFTER_MS;
		});
		if (!stale.length) return;
		const work = Promise.allSettled(
			stale.map((row) =>
				syncConnection(client, row, now).catch((e) =>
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
