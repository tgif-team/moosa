// When we ask the bank (#46). Banks have no push, so there are two moments:
// - the user is looking (opens the app, pulls to refresh): ask right away and
//   say the user is present, which lifts the banks' daily fetch limit;
// - nobody is looking: at most four times a day, without claiming a user.
// A timer must never send the user's details: that would be a false claim.
import { db } from "@moosa/db";
import type { Context, MiddlewareHandler } from "hono";
import { auth } from "../../auth";
import { isPendingDeletion, pendingDeletionIds } from "../pending-deletion";
import {
	asSetup,
	type BankSetups,
	bankClient,
	type Psu,
	readSetups,
	setupsFor,
} from "./client";
import { refreshStaleBanks } from "./store";

/** Someone opening the app twice in a minute asks the bank once. */
const PRESENT_EVERY_MS = 60_000;
/** Four times a day. */
const BACKGROUND_EVERY_MS = 6 * 3_600_000;
const SCHEDULE_TICK_MS = 15 * 60_000;

/** The details of the person making this request, or null without an address. */
export function psuFrom(c: Context): Psu | null {
	// Set by our proxy (Caddy), which does not pass on a client's own value.
	const ip = c.req.header("x-forwarded-for")?.split(",")[0]?.trim();
	if (!ip) return null;
	return {
		ip,
		userAgent: c.req.header("user-agent") ?? "Moosa",
		accept: c.req.header("accept"),
		language: c.req.header("accept-language"),
	};
}

/**
 * Each connection is fetched with the application it was made with, and only
 * while this user may still use that application.
 */
export const clientsFor = (setups: BankSetups, userId: string) => {
	const mine = setupsFor(setups, userId);
	return (row: { setup: string }) => {
		const config = mine[asSetup(row.setup)];
		return config ? bankClient(config) : null;
	};
};

/** Before a review: bring in what the bank has, waiting a few seconds at most. */
export const refreshBankOnOpen: MiddlewareHandler = async (c, next) => {
	const setups = readSetups();
	if ((setups.default || setups.production) && c.req.method === "GET") {
		const session = await auth.api.getSession({ headers: c.req.raw.headers });
		const userId = session?.user.id;
		if (userId && !(await isPendingDeletion(userId))) {
			const psu = psuFrom(c);
			await refreshStaleBanks(userId, clientsFor(setups, userId), {
				psu,
				everyMs: psu ? PRESENT_EVERY_MS : BACKGROUND_EVERY_MS,
				budgetMs: 5000,
			});
		}
	}
	await next();
};

/** Users with a bank connection, except those waiting to be deleted (#120). */
export async function scheduledBankUsers(): Promise<string[]> {
	const rows = await db.query.bankConnections.findMany({
		columns: { userId: true },
	});
	const pending = await pendingDeletionIds();
	return [...new Set(rows.map((r) => r.userId))].filter(
		(id) => !pending.has(id),
	);
}

/** Keeps connections current while nobody has the app open. */
export function startBankSchedule() {
	const tick = async () => {
		const setups = readSetups();
		if (!setups.default && !setups.production) return;
		for (const userId of await scheduledBankUsers())
			await refreshStaleBanks(userId, clientsFor(setups, userId), {
				psu: null,
				everyMs: BACKGROUND_EVERY_MS,
				budgetMs: 60_000,
			});
	};
	setInterval(() => {
		tick().catch((e) =>
			console.warn(
				`bank schedule skipped: ${e instanceof Error ? e.name : "error"}`,
			),
		);
	}, SCHEDULE_TICK_MS).unref();
}
