// Moosa's own test bank: no Enable Banking, no sign-in. Anyone may connect it.
// Its "login" goes straight to our callback and its purchases are the demo
// persona's, all invented. It answers like the real client, so connecting,
// syncing and removing run the same code as with a real bank.
import { buildGymMembership, buildPersona, localDate } from "@moosa/db";
import type { BankClient, BankConfig, EbTransaction } from "./client";

export const DEMO_APP_ID = "moosa-test-bank";
export const DEMO_BANK = "Moosa Test Bank";
const CONSENT_DAYS = 90;
/** The test account's balance (#270), invented like the rest. */
export const DEMO_BALANCE = "84236.00";

export function readDemoConfig(env = process.env): BankConfig {
	const origin = (env.BETTER_AUTH_URL || "http://localhost:3001").replace(
		/\/+$/,
		"",
	);
	return {
		appId: DEMO_APP_ID,
		privateKey: "",
		redirectUrl: `${origin}/api/bank/callback`,
		sandbox: true,
		allowedUserIds: [],
	};
}

/** The persona covers this many days; the bank is asked for about 90. */
const PERSONA_DAYS = 42;

/**
 * The persona's purchases before `anchor`, three of its six-week runs back to
 * back, so no day the bank is asked about is empty (an empty day would count
 * as a day without spending). The account keeps the day it was connected, so
 * every later fetch returns the same entries and adds no copies.
 */
export function demoEntries(anchor: Date): EbTransaction[] {
	const runs = [0, 1, 2].map(
		(n) => new Date(anchor.getTime() - n * PERSONA_DAYS * 86_400_000),
	);
	const all = [
		...runs.flatMap((end) => buildPersona(end).transactions),
		// Monthly: today's two payments and the two before them.
		...buildGymMembership(anchor),
		...buildGymMembership(new Date(anchor.getTime() - 61 * 86_400_000)),
	];
	return all.map((t) => {
		const day = localDate(new Date(t.occurredAt));
		return {
			entry_reference: `demo-${t.occurredAt}-${t.merchantName}-${t.money.amount}`,
			transaction_amount: {
				amount: t.money.amount,
				currency: t.money.currency,
			},
			credit_debit_indicator: "DBIT",
			status: "BOOK",
			transaction_date: day,
			booking_date: day,
			creditor: { name: t.merchantName },
			moosa_category: t.category,
		};
	});
}

const anchorOf = (accountUid: string) =>
	new Date(`${accountUid.slice("demo-".length)}T12:00:00Z`);

export function demoClient(
	config: BankConfig,
	now: () => Date = () => new Date(),
): BankClient {
	return {
		async banks() {
			return [{ name: DEMO_BANK, country: "HU", logo: null }];
		},
		async startAuth({ state }) {
			const url = new URL(config.redirectUrl);
			url.searchParams.set("state", state);
			url.searchParams.set("code", "test-bank");
			return { url: url.toString() };
		},
		async createSession() {
			const today = localDate(now());
			return {
				session_id: `demo-${today}`,
				access: {
					valid_until: new Date(
						now().getTime() + CONSENT_DAYS * 86_400_000,
					).toISOString(),
				},
				accounts: [
					{
						uid: `demo-${today}`,
						currency: "HUF",
						identification_hash: "moosa-test-account",
						cash_account_type: "CACC",
					},
				],
			};
		},
		async deleteSession() {
			return {};
		},
		// The persona's account holds what a student has a week before payday.
		async balances() {
			return [
				{
					balance_amount: { amount: DEMO_BALANCE, currency: "HUF" },
					balance_type: "ITAV",
					last_change_date_time: now().toISOString(),
				},
			];
		},
		async transactions(accountUid, dateFrom) {
			return demoEntries(anchorOf(accountUid)).filter(
				(t) => (t.transaction_date as string) >= dateFrom,
			);
		},
	};
}
