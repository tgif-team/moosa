// Enable Banking (https://enablebanking.com/docs/api/reference/). The private
// key signs a short token per request and never leaves the server.
import { createSign } from "node:crypto";
import type { BankError } from "@moosa/shared";
import { DEMO_APP_ID, demoClient, readDemoConfig } from "./demo";

const API = "https://api.enablebanking.com";
const MAX_PAGES = 50;

export type BankConfig = {
	appId: string;
	privateKey: string;
	redirectUrl: string;
	/** A sandbox application has only test banks, so anyone may use it. */
	sandbox: boolean;
	/** With real banks, only these user ids may connect. */
	allowedUserIds: string[];
};

/**
 * Which Enable Banking application a connection was made with (#74).
 * "default" is the EB_* one (the sandbox on the deployed server),
 * "production" the EB_PROD_* one, for allow-listed users' real banks, and
 * "demo" Moosa's own test bank (./demo.ts), for everyone.
 */
export type BankSetup = "default" | "production" | "demo";

/** Both applications, either may be missing, and the built-in test bank. */
export type BankSetups = Record<"default" | "production", BankConfig | null> & {
	demo?: BankConfig | null;
};

const allowList = (env: NodeJS.ProcessEnv) =>
	(env.EB_ALLOWED_USER_IDS ?? "")
		.split(",")
		.map((id: string) => id.trim())
		.filter(Boolean);

export function readConfig(env = process.env): BankConfig | null {
	const { EB_APP_ID, EB_PRIVATE_KEY_PEM, EB_REDIRECT_URL } = env;
	if (!EB_APP_ID || !EB_PRIVATE_KEY_PEM || !EB_REDIRECT_URL) return null;
	return {
		appId: EB_APP_ID,
		privateKey: EB_PRIVATE_KEY_PEM.replaceAll("\\n", "\n"),
		redirectUrl: EB_REDIRECT_URL,
		sandbox: env.EB_SANDBOX === "true",
		allowedUserIds: allowList(env),
	};
}

/**
 * The production application, next to the default one. Real banks only, for
 * EB_ALLOWED_USER_IDS. The redirect URL is shared unless EB_PROD_REDIRECT_URL.
 */
export function readProdConfig(env = process.env): BankConfig | null {
	const { EB_PROD_APP_ID, EB_PROD_PRIVATE_KEY_PEM } = env;
	const redirectUrl = env.EB_PROD_REDIRECT_URL || env.EB_REDIRECT_URL;
	if (!EB_PROD_APP_ID || !EB_PROD_PRIVATE_KEY_PEM || !redirectUrl) return null;
	return {
		appId: EB_PROD_APP_ID,
		privateKey: EB_PROD_PRIVATE_KEY_PEM.replaceAll("\\n", "\n"),
		redirectUrl,
		sandbox: false,
		allowedUserIds: allowList(env),
	};
}

export const readSetups = (env = process.env): BankSetups => ({
	default: readConfig(env),
	production: readProdConfig(env),
	demo: readDemoConfig(env),
});

export const mayConnect = (config: BankConfig, userId: string) =>
	config.sandbox || config.allowedUserIds.includes(userId);

/** The setups this user may connect with; empty when none. */
export function setupsFor(setups: BankSetups, userId: string) {
	const out: Partial<Record<BankSetup, BankConfig>> = {};
	for (const key of ["default", "production", "demo"] as const) {
		const config = setups[key];
		if (config && mayConnect(config, userId)) out[key] = config;
	}
	return out;
}

/** A stored setup name; anything unknown is the default one. */
export const asSetup = (value: string): BankSetup =>
	value === "production" || value === "demo" ? value : "default";

/** Signs nothing usable: for removing a connection whose setup is gone. */
export const NO_CONFIG: BankConfig = {
	appId: "",
	privateKey: "",
	redirectUrl: "",
	sandbox: false,
	allowedUserIds: [],
};

export class BankFailure extends Error {
	constructor(
		readonly code: BankError["code"],
		message: string,
	) {
		super(message);
		this.name = "BankFailure";
	}
}

export type EbAspsp = {
	name: string;
	country: string;
	logo?: string | null;
	maximum_consent_validity?: number;
};

export type EbAccount = {
	uid: string;
	currency?: string | null;
	identification_hash?: string | null;
	account_id?: { iban?: string | null } | null;
	/** ISO 20022: CACC current, SVGS savings, CARD, LOAN, CASH, OTHR (#307). */
	cash_account_type?: string | null;
};

export type EbTransaction = {
	entry_reference?: string | null;
	transaction_amount: { amount: string; currency: string };
	credit_debit_indicator?: "DBIT" | "CRDT";
	status?: string | null;
	transaction_date?: string | null;
	booking_date?: string | null;
	value_date?: string | null;
	creditor?: { name?: string | null } | null;
	debtor?: { name?: string | null } | null;
	remittance_information?: string[] | null;
	merchant_category_code?: string | null;
	/** Funds on the account right after this entry; optional (#307). */
	balance_after_transaction?: { amount: string; currency: string } | null;
	/** Only Moosa's own test bank sets it (./demo.ts): the category is known. */
	moosa_category?: string | null;
};

/** One of an account's balances (#270). */
export type EbBalance = {
	balance_amount: { amount: string; currency: string };
	/** ISO 20022 code: ITAV interim available, CLBD closing booked, … */
	balance_type?: string | null;
	last_change_date_time?: string | null;
	reference_date?: string | null;
};

/** The person asking right now. Sent only for requests they started. */
export type Psu = {
	ip: string;
	userAgent: string;
	accept?: string;
	language?: string;
};

const psuHeaders = (psu: Psu): Record<string, string> => ({
	"Psu-Ip-Address": psu.ip,
	"Psu-User-Agent": psu.userAgent,
	...(psu.accept ? { "Psu-Accept": psu.accept } : {}),
	...(psu.language ? { "Psu-Accept-Language": psu.language } : {}),
});

export type EbSession = {
	session_id: string;
	access: { valid_until: string };
	accounts: EbAccount[];
};

export function signToken(config: BankConfig, now = new Date()) {
	const iat = Math.floor(now.getTime() / 1000);
	const part = (value: object) =>
		Buffer.from(JSON.stringify(value)).toString("base64url");
	const body = `${part({ typ: "JWT", alg: "RS256", kid: config.appId })}.${part(
		{
			iss: "enablebanking.com",
			aud: "api.enablebanking.com",
			iat,
			exp: iat + 600,
		},
	)}`;
	const signature = createSign("RSA-SHA256")
		.update(body)
		.sign(config.privateKey, "base64url");
	return `${body}.${signature}`;
}

export function bankClient(
	config: BankConfig,
	fetcher: typeof fetch = fetch,
): BankClient {
	return config.appId === DEMO_APP_ID
		? demoClient(config)
		: enableBankingClient(config, fetcher);
}

function enableBankingClient(config: BankConfig, fetcher: typeof fetch) {
	async function call<T>(
		method: string,
		path: string,
		body?: object,
		extra: Record<string, string> = {},
	) {
		let res: Response;
		try {
			res = await fetcher(`${API}${path}`, {
				method,
				headers: {
					Authorization: `Bearer ${signToken(config)}`,
					...(body ? { "Content-Type": "application/json" } : {}),
					...extra,
				},
				body: body ? JSON.stringify(body) : undefined,
				signal: AbortSignal.timeout(30_000),
			});
		} catch {
			throw new BankFailure(
				"bank_unreachable",
				"We couldn't reach the bank. Please try again in a few minutes.",
			);
		}
		if (res.ok) return (await res.json()) as T;
		const detail = (await res.json().catch(() => ({}))) as { error?: unknown };
		const code = String(detail.error ?? "");
		// Status and error code only: bank messages can name the account.
		console.warn(`enable banking ${res.status} ${code}`);
		if (res.status === 429 || code.includes("RATE_LIMIT"))
			throw new BankFailure(
				"rate_limited",
				"Your bank's request limit is reached. Try again in a few hours.",
			);
		if (code.includes("SESSION"))
			throw new BankFailure(
				"session_expired",
				"The bank connection expired. Please connect again.",
			);
		throw new BankFailure(
			"bank_unreachable",
			"The bank didn't answer as expected. Please try again later.",
		);
	}

	return {
		/** Banks for one country, or for every country without one. */
		async banks(country?: string) {
			const query = new URLSearchParams({ psu_type: "personal" });
			if (country) query.set("country", country);
			const out = await call<{ aspsps: EbAspsp[] }>("GET", `/aspsps?${query}`);
			return out.aspsps;
		},
		startAuth(input: {
			bank: string;
			country: string;
			state: string;
			validUntil: Date;
		}) {
			return call<{ url: string }>("POST", "/auth", {
				access: { valid_until: input.validUntil.toISOString() },
				aspsp: { name: input.bank, country: input.country },
				state: input.state,
				redirect_url: config.redirectUrl,
				psu_type: "personal",
			});
		},
		createSession(code: string) {
			return call<EbSession>("POST", "/sessions", { code });
		},
		deleteSession(sessionId: string) {
			return call("DELETE", `/sessions/${encodeURIComponent(sessionId)}`);
		},
		/** The account's balances as the bank reports them (#270). */
		async balances(accountUid: string, psu: Psu | null = null) {
			const out = await call<{ balances: EbBalance[] }>(
				"GET",
				`/accounts/${encodeURIComponent(accountUid)}/balances`,
				undefined,
				psu ? psuHeaders(psu) : {},
			);
			return out.balances;
		},
		async transactions(
			accountUid: string,
			dateFrom: string,
			psu: Psu | null = null,
		) {
			const all: EbTransaction[] = [];
			let next: string | undefined;
			for (let page = 0; page < MAX_PAGES; page++) {
				const query = new URLSearchParams({ date_from: dateFrom });
				if (next) query.set("continuation_key", next);
				const out = await call<{
					transactions: EbTransaction[];
					continuation_key?: string | null;
				}>(
					"GET",
					`/accounts/${encodeURIComponent(accountUid)}/transactions?${query}`,
					undefined,
					psu ? psuHeaders(psu) : {},
				);
				all.push(...out.transactions);
				next = out.continuation_key ?? undefined;
				if (!next) break;
			}
			return all;
		},
	};
}

export type BankClient = ReturnType<typeof enableBankingClient>;
