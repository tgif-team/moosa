import type {
	BankCompleteResponse,
	BankConnection,
	BankConnectionsResponse,
	BankListItem,
	HabitSummary,
} from "@moosa/shared";
import type { Result } from "./api";
import { bankConsent } from "./bank-consent";

// Pure helpers for "Connect your bank" (#46): reading the login's return
// URL, turning server errors into calm lines, waiting for the first fetch,
// and the small texts around a connection. No React Native imports, so the
// tests run in plain Node.

/** What the bank login came back with. */
export type AuthReturn =
	| { kind: "code"; code: string; state: string }
	| { kind: "problem"; problem: BankProblem; state: string | null };

/** Every way a bank step can end without a connection, in the user's terms. */
export type BankProblem =
	| "cancelled"
	| "expired"
	| "unreachable"
	| "rate_limited"
	| "no_accounts"
	| "unknown_bank"
	| "not_available"
	| "offline"
	| "signed_out"
	| "server"
	| "failed";

/** The query of a URL as a plain map, without relying on URLSearchParams (patchy in React Native). */
export function queryParams(url: string): Record<string, string> {
	const q = url.indexOf("?");
	if (q < 0) return {};
	const hash = url.indexOf("#", q);
	const query = url.slice(q + 1, hash < 0 ? undefined : hash);
	const out: Record<string, string> = {};
	for (const part of query.split("&")) {
		if (!part) continue;
		const eq = part.indexOf("=");
		const key = eq < 0 ? part : part.slice(0, eq);
		const value = eq < 0 ? "" : part.slice(eq + 1);
		try {
			out[decodeURIComponent(key.replace(/\+/g, " "))] = decodeURIComponent(
				value.replace(/\+/g, " "),
			);
		} catch {
			// A broken escape: skip that pair rather than lose the rest.
		}
	}
	return out;
}

/** What an `error` value from the bank or our callback means. */
function problemFromError(error: string): BankProblem {
	const e = error.toLowerCase();
	if (e === "expired" || e === "login_expired" || e === "session_expired")
		return "expired";
	if (
		e === "access_denied" ||
		e === "not_approved" ||
		e === "cancelled" ||
		e === "canceled" ||
		e === "user_cancelled"
	)
		return "cancelled";
	// OAuth's "the bank's side broke": say it was the bank, not a vague failure.
	if (e === "server_error" || e === "temporarily_unavailable")
		return "unreachable";
	return "failed";
}

/**
 * Reads `code`, `state` or `error` from the params the login returned with
 * (moosa://bank?… in a build, exp://…/--/bank?… in Expo Go). Null when there
 * is nothing to act on.
 */
export function authReturnFromParams(
	params: Record<string, string | string[] | undefined>,
): AuthReturn | null {
	const one = (v: string | string[] | undefined) =>
		(Array.isArray(v) ? v[0] : v)?.trim() || null;
	const code = one(params.code);
	const state = one(params.state);
	const error = one(params.error);
	if (error)
		return { kind: "problem", problem: problemFromError(error), state };
	if (code && state) return { kind: "code", code, state };
	if (code || state) return { kind: "problem", problem: "failed", state };
	return null;
}

export function parseAuthReturn(url: string): AuthReturn | null {
	return authReturnFromParams(queryParams(url));
}

/** The result of WebBrowser.openAuthSessionAsync, as far as it matters here. */
export type BrowserResult = { type: string; url?: string };

export function authOutcome(result: BrowserResult): AuthReturn {
	if (result.type === "success" && result.url) {
		return (
			parseAuthReturn(result.url) ?? {
				kind: "problem",
				problem: "failed",
				state: null,
			}
		);
	}
	if (result.type === "cancel" || result.type === "dismiss")
		return { kind: "problem", problem: "cancelled", state: null };
	// "locked": another login window is still open.
	return { kind: "problem", problem: "failed", state: null };
}

/**
 * A failed call, mapped to a problem. The status comes first: 401, 404 and
 * 500 carry no `code`.
 */
export function bankProblem(status: number, body: unknown): BankProblem {
	if (status === 0) return "offline";
	if (status === 401) return "signed_out";
	if (status === 404) return "not_available";
	if (status === 500) return "server";
	const code =
		body && typeof body === "object" && "code" in body
			? (body as { code: unknown }).code
			: null;
	switch (code) {
		case "login_expired":
		case "session_expired":
			return "expired";
		case "rate_limited":
			return "rate_limited";
		case "bank_unreachable":
			return "unreachable";
		case "no_accounts":
			return "no_accounts";
		case "unknown_bank":
			return "unknown_bank";
		case "not_configured":
		case "not_allowed":
			return "not_available";
	}
	if (status === 429) return "rate_limited";
	if (status === 502 || status === 503 || status === 504) return "unreachable";
	return "failed";
}

/** One calm line per problem: what happened, that nothing was kept, what you could do. */
export function problemText(
	problem: BankProblem,
	bank?: string | null,
): string {
	const yourBank = bank?.trim() || "Your bank";
	switch (problem) {
		case "cancelled":
			return bankConsent.cancelled;
		case "expired":
			return "That bank login timed out, so nothing was connected. You could start again.";
		case "unreachable":
			return `${yourBank} didn't answer just now. You could try again in a minute, or upload a statement file instead.`;
		case "rate_limited":
			return `${yourBank} asked Moosa to slow down. You could try again in a few minutes.`;
		case "no_accounts":
			return `${yourBank} didn't share an account with Moosa. You could try again and pick one.`;
		case "unknown_bank":
			return "Moosa couldn't find that bank. You could pick it again from the list.";
		case "not_available":
			return "Connecting a bank isn't open for your account yet. You could upload a statement file instead.";
		case "offline":
			return "Moosa couldn't reach the internet. Check your connection and try again.";
		case "signed_out":
			return "You've been signed out. Sign in again, then you could try once more.";
		case "server":
			return "Something went wrong on our side. You could try again in a minute.";
		case "failed":
			return bankConsent.failed;
	}
}

/** "From OTP Bank, account ending 1234". */
export function accountLine(
	connection: Pick<BankConnection, "bank" | "accounts">,
): string {
	const ends = connection.accounts
		.map((a) => a.last4.trim())
		.filter(Boolean)
		.slice(0, 3);
	if (ends.length === 0) return `From ${connection.bank}`;
	if (ends.length === 1)
		return `From ${connection.bank}, account ending ${ends[0]}`;
	const list = `${ends.slice(0, -1).join(", ")} and ${ends.at(-1)}`;
	return `From ${connection.bank}, accounts ending ${list}`;
}

/** Shown when the bank's purchases matched ones a statement file brought in. */
export function linkedLine(linked: number): string | null {
	if (linked <= 0) return null;
	return "Some of these were already in from your statement file. Moosa matched them, so nothing counts twice.";
}

/** Lowercase without accents, so "otp" finds "OTP Bank" and "kh" finds "K&H". */
function fold(s: string): string {
	return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
}

/** The banks matching a search, in the server's order (the test bank first in sandbox). */
export function filterBanks(
	banks: readonly BankListItem[],
	query: string,
): BankListItem[] {
	const q = fold(query);
	if (!q) return [...banks];
	return banks.filter((b) => fold(b.name).includes(q));
}

/** The letter shown when a bank has no logo. */
export function bankInitial(name: string): string {
	const letter = name.trim().match(/[\p{L}\p{N}]/u)?.[0];
	return letter ? letter.toUpperCase() : "?";
}

// Waiting for the first fetch -------------------------------------------------

/** About a minute on top of the server's own 20-second budget. */
export const SYNC_POLL = { intervalMs: 3000, maxTries: 20 } as const;

export type SyncWait =
	| { kind: "done"; connection: BankConnection }
	| { kind: "still_syncing"; connection: BankConnection }
	| { kind: "gone" };

/**
 * Polls the connections until this one stops syncing, at most `maxTries`
 * times. A failed poll counts as a try and the wait goes on, so one dropped
 * request doesn't end it.
 */
export async function waitForSync(
	connection: BankConnection,
	deps: {
		connections: () => Promise<Result<BankConnectionsResponse>>;
		sleep: (ms: number) => Promise<void>;
		/** Stops early, e.g. when the screen goes away. */
		cancelled?: () => boolean;
	},
	opts: { intervalMs: number; maxTries: number } = SYNC_POLL,
): Promise<SyncWait> {
	let latest = connection;
	for (let i = 0; i < opts.maxTries; i++) {
		await deps.sleep(opts.intervalMs);
		if (deps.cancelled?.()) break;
		const res = await deps.connections();
		if (!res.ok) continue;
		const found = res.data.connections.find((c) => c.id === connection.id);
		if (!found) return { kind: "gone" };
		latest = found;
		if (!found.syncing) return { kind: "done", connection: found };
	}
	return { kind: "still_syncing", connection: latest };
}

/** Where a finished bank login leads. */
export type BankOutcome =
	| {
			kind: "found";
			connection: BankConnection | null;
			summary: HabitSummary;
			linked: number;
	  }
	| {
			kind: "later";
			connection: BankConnection;
			/** "warning": the fetch failed for now; "syncing": still running. */
			reason: "warning" | "syncing";
	  }
	| { kind: "problem"; problem: BankProblem };

/**
 * Turns POST /api/bank/complete into what the screen shows next: the
 * summary, "connected, purchases come in shortly", or a problem. While the
 * first fetch runs on in the background it waits (capped), then reads the
 * summary over all purchases.
 */
export async function resolveComplete(
	res: Result<BankCompleteResponse>,
	deps: {
		connections: () => Promise<Result<BankConnectionsResponse>>;
		summary: () => Promise<Result<HabitSummary>>;
		sleep: (ms: number) => Promise<void>;
		cancelled?: () => boolean;
		/** Called once the server says it is still fetching. */
		onSyncing?: () => void;
	},
	opts: { intervalMs: number; maxTries: number } = SYNC_POLL,
): Promise<BankOutcome> {
	if (!res.ok)
		return { kind: "problem", problem: bankProblem(res.status, res.body) };
	const { connection, warning, syncing, summary, linked } = res.data;
	if (warning) {
		return connection
			? { kind: "later", connection, reason: "warning" }
			: { kind: "problem", problem: "unreachable" };
	}
	if (!syncing) {
		if (summary) return { kind: "found", connection, summary, linked };
		return connection
			? { kind: "later", connection, reason: "syncing" }
			: { kind: "problem", problem: "failed" };
	}
	if (!connection) return { kind: "problem", problem: "failed" };
	deps.onSyncing?.();
	const wait = await waitForSync(connection, deps, opts);
	if (wait.kind === "gone") return { kind: "problem", problem: "failed" };
	if (wait.kind === "still_syncing")
		return { kind: "later", connection: wait.connection, reason: "syncing" };
	const after = await deps.summary();
	if (!after.ok)
		return { kind: "later", connection: wait.connection, reason: "syncing" };
	return {
		kind: "found",
		connection: wait.connection,
		summary: after.data,
		linked,
	};
}

/** The connection to show in onboarding: the newest active one. */
export function activeConnection(
	connections: readonly BankConnection[],
): BankConnection | null {
	return connections.find((c) => c.status === "active") ?? null;
}
