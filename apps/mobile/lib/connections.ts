import type { BankConnection, BankConnectionsResponse } from "@moosa/shared";
import { formatDate, formatTime, localDate } from "./display";

// Pure helpers for the Connections screen (#53): what each card says.

/**
 * The bank card shows when connecting is on, and also when a connection is
 * left over with the feature off, so it can still be removed.
 */
export function showBank(res: BankConnectionsResponse): boolean {
	return res.available || res.connections.length > 0;
}

/** "Account ending 1234", or "Accounts ending 1234 and 9876". */
export function bankAccountsLine(c: BankConnection): string | null {
	const ends = c.accounts.map((a) => a.last4);
	if (ends.length === 0) return null;
	if (ends.length === 1) return `Account ending ${ends[0]}`;
	return `Accounts ending ${ends.slice(0, -1).join(", ")} and ${ends.at(-1)}`;
}

/** When it last updated, or what to do once the bank's permission ended. */
export function bankStatusLine(c: BankConnection, now = new Date()): string {
	if (c.status === "expired")
		return `The bank's permission ended on ${formatDate(localDate(new Date(c.validUntil)))}. Connect again to keep new purchases coming.`;
	if (!c.lastSyncedAt) return "Not updated yet";
	const day = localDate(new Date(c.lastSyncedAt));
	const when = day === localDate(now) ? "today" : formatDate(day);
	return `Updated ${when} at ${formatTime(c.lastSyncedAt)}`;
}

/** The line after "Update now". */
export function syncedLine(imported: number): string {
	if (imported === 0) return "Up to date. No new purchases.";
	return `Updated. ${imported === 1 ? "1 new purchase" : `${imported} new purchases`}.`;
}

/** The disconnect alert's message. */
export function disconnectMessage(bank: string): string {
	return `Moosa stops reading ${bank}, and the purchases it brought in are removed. This can't be undone.`;
}

/** What purchase history Moosa already holds, or null when it has none. */
export function historyLine(s: {
	purchases: number;
	period: { from: string; to: string } | null;
}): string | null {
	if (s.purchases === 0) return null;
	const n = s.purchases === 1 ? "1 purchase" : `${s.purchases} purchases`;
	const span = s.period
		? `, from ${formatDate(s.period.from)} to ${formatDate(s.period.to)}`
		: "";
	return `Moosa has ${n}${span}.`;
}

/** The bank row's status in the list: the bank's name, or what to do. */
export function bankDetail(connections: readonly BankConnection[]): string {
	if (connections.length === 0) return "Not connected";
	const names = connections.map((c) => c.bank);
	const list =
		names.length === 1
			? names[0]
			: `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
	return connections.some((c) => c.status === "expired")
		? `${list}, needs reconnecting`
		: (list ?? "");
}

/** The calendar row's status in the list. */
export function calendarDetail(
	sources: readonly { kind: "device" | "link"; label: string }[],
): string {
	if (sources.length === 0) return "Not connected";
	if (sources.length > 1) return `${sources.length} calendars`;
	const only = sources[0];
	return only?.kind === "device"
		? "This phone's calendar"
		: (only?.label ?? "");
}
