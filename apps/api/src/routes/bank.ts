import { randomUUID } from "node:crypto";
import { zValidator } from "@hono/zod-validator";
import { and, bankAuthStates, db, eq, sql } from "@moosa/db";
import {
	type BankCompleteResponse,
	type BankError,
	type BankListItem,
	bankCompleteSchema,
	bankConnectSchema,
	idSchema,
} from "@moosa/shared";
import { Hono, type MiddlewareHandler } from "hono";
import { HTTPException } from "hono/http-exception";
import { auth } from "../auth";
import {
	asSetup,
	type BankClient,
	type BankConfig,
	BankFailure,
	type BankSetup,
	type BankSetups,
	bankClient,
	type EbAspsp,
	NO_CONFIG,
	readConfig,
	readProdConfig,
	setupsFor,
} from "../lib/bank/client";
import { readDemoConfig } from "../lib/bank/demo";
import { psuFrom } from "../lib/bank/refresh";
import {
	connectionWire,
	deleteConnection,
	getConnection,
	listConnections,
	type SyncResult,
	saveSession,
	syncConnection,
} from "../lib/bank/store";
import { userSummary } from "../lib/import/history";

/**
 * Bank connection (#46) through Enable Banking. Read-only: no payments.
 * Shapes: packages/shared/src/bank.ts. Contract:
 * docs/superpowers/specs/2026-12-05-bank-onboarding-contract.md.
 */

const APP_RETURN = "moosa://bank";
const LOGIN_MINUTES = 10;
/** A used login can be sent again this long and gets the current result. */
const RETRY_MINUTES = 10;
const MAX_CONSENT_SECONDS = 90 * 86_400;
/** How long /complete waits for the first fetch before it continues alone. */
const COMPLETE_BUDGET_MS = 20_000;
/** A repeat waits this long for the first request to save the connection. */
const RETRY_WAIT_MS = 35_000;

const bad = (code: BankError["code"], error: string): BankError => ({
	code,
	error,
});

const MSG = {
	badRequest: "Something about that request wasn't right. Please try again.",
	notConfigured: "Connecting a bank isn't available yet.",
	notAllowed: "Connecting a bank isn't open for this account yet.",
	loginExpired: "That bank login is no longer valid. Please start again.",
	noAccounts: "The bank didn't share any account.",
	stillWorking:
		"The bank is still answering. Please try again in a few seconds.",
	fetchFailed: "We couldn't fetch your purchases yet. Please try again later.",
	notFound: "Bank connection not found",
} as const;

/** The setups the signed-in user may connect with. */
type Mine = Partial<Record<BankSetup, BankConfig>>;

type Env = { Variables: { userId: string; setups: Mine } };

export type BankDeps = {
	/** SEAM: tests inject their own settings and a faked Enable Banking. */
	config: () => BankConfig | null;
	/** The production application next to `config` (#74); none when left out. */
	prodConfig?: () => BankConfig | null;
	/** Moosa's own test bank (lib/bank/demo.ts); none when left out. */
	demoConfig?: () => BankConfig | null;
	fetcher?: typeof fetch;
	/** SEAM: tests sign in without a session cookie. */
	userId?: (headers: Headers) => Promise<string | null>;
	/** SEAM: tests shorten the first fetch's time budget. */
	completeBudgetMs?: number;
};

const sessionUser = async (headers: Headers) =>
	(await auth.api.getSession({ headers }))?.user.id ?? null;

// Expo Go returns through exp://, which any dev server can claim: test banks,
// or real banks for an allow-listed team member (#74).
const allowedReturn = (url: string, config: BankConfig, userId: string) =>
	url.startsWith("moosa://") ||
	(url.startsWith("exp://") &&
		(config.sandbox || config.allowedUserIds.includes(userId)));

/** Enable Banking's sandbox test bank ("Mock ASPSP"). */
const isMock = (name: string) => /\bmock\b/i.test(name);

/** Bank lists barely change: each is asked for at most this often. */
const LIST_MS = 5 * 60_000;

type ListCache = (
	key: string,
	load: () => Promise<EbAspsp[]>,
) => Promise<EbAspsp[]>;

/** Keeps each list for LIST_MS; a failed fetch is not kept. */
function listCache(): ListCache {
	const lists = new Map<string, { at: number; banks: Promise<EbAspsp[]> }>();
	return (key, load) => {
		const hit = lists.get(key);
		if (hit && Date.now() - hit.at < LIST_MS) return hit.banks;
		const banks = load();
		lists.set(key, { at: Date.now(), banks });
		banks.catch(() => {
			if (lists.get(key)?.banks === banks) lists.delete(key);
		});
		return banks;
	};
}

/**
 * The banks to offer for `country`. In sandbox the test bank is added from
 * wherever Enable Banking lists it, and comes first.
 */
async function bankList(
	eb: BankClient,
	config: BankConfig,
	country: string,
	cache: ListCache,
): Promise<EbAspsp[]> {
	const app = `${config.appId}|${config.sandbox}`;
	const banks = [
		...(await cache(`${app}|${country}`, () => eb.banks(country))),
	];
	if (config.sandbox && !banks.some((b) => isMock(b.name))) {
		// Only the test bank is kept from the list of every country.
		const [mock] = await cache(`${app}|mock`, async () =>
			(await eb.banks()).filter((b) => isMock(b.name)),
		);
		if (mock) banks.push(mock);
	}
	const mockFirst = (b: EbAspsp) => (config.sandbox && isMock(b.name) ? 0 : 1);
	return banks.sort(
		(a, b) => mockFirst(a) - mockFirst(b) || a.name.localeCompare(b.name),
	);
}

type Offer = { bank: EbAspsp; setup: BankSetup; config: BankConfig };

/**
 * The banks this user is offered, each with the setup it connects through.
 * With the built-in test bank: it comes first, then the real banks this user
 * may use; Enable Banking's sandbox is not offered, as its test bank needs a
 * sign-in of its own. Without it: production's real banks plus the sandbox
 * test bank, or else the default setup's list, as before #74.
 */
async function offers(
	mine: Mine,
	country: string,
	client: (config: BankConfig) => BankClient,
	cache: ListCache,
): Promise<Offer[]> {
	const from = async (setup: BankSetup, config: BankConfig) =>
		(await bankList(client(config), config, country, cache)).map((bank) => ({
			bank,
			setup,
			config,
		}));
	if (mine.demo) {
		const real: Offer[] = mine.production
			? await from("production", mine.production)
			: mine.default && !mine.default.sandbox
				? await from("default", mine.default)
				: [];
		return [...(await from("demo", mine.demo)), ...real];
	}
	if (!mine.production)
		return mine.default ? from("default", mine.default) : [];
	const test =
		mine.default?.sandbox === true
			? (await from("default", mine.default)).filter((o) => isMock(o.bank.name))
			: [];
	return [...test, ...(await from("production", mine.production))];
}

const toListItem = (b: EbAspsp, config: BankConfig): BankListItem => ({
	name: b.name,
	country: b.country,
	logo: b.logo || null,
	// In a sandbox application every bank is a test environment, not just the mock.
	sandbox: config.sandbox,
});

const escapeHtml = (text: string) =>
	text.replace(
		/[&<>"']/g,
		(ch) =>
			({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
				ch
			] as string,
	);

/** The calm page for a bank login that is no longer valid. */
export function expiredPage(backUrl: string) {
	const href = escapeHtml(backUrl);
	return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Moosa</title>
<style>
body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;font-family:-apple-system,system-ui,sans-serif;background:#f7f5f0;color:#1d1d1b}
main{max-width:22rem;padding:2rem 1.5rem;text-align:center}
h1{font-size:1.25rem;margin:0 0 .75rem}
p{margin:0 0 1.5rem;line-height:1.5;color:#55534e}
a{display:inline-block;padding:.8rem 1.4rem;border-radius:999px;background:#1d1d1b;color:#fff;text-decoration:none;font-weight:600}
@media (prefers-color-scheme:dark){body{background:#151513;color:#f2f0ea}p{color:#b5b2aa}a{background:#f2f0ea;color:#151513}}
</style>
</head>
<body>
<main>
<h1>This bank login has expired</h1>
<p>Go back to Moosa and try again.</p>
<a href="${href}">Back to Moosa</a>
</main>
</body>
</html>`;
}

/** What the app may show when the first fetch failed; never the error itself. */
const warningFor = (error: unknown) =>
	error instanceof BankFailure ? error.message : MSG.fetchFailed;

type AuthState = typeof bankAuthStates.$inferSelect;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export type LoginTurn =
	| { kind: "claimed"; row: AuthState }
	| { kind: "connected"; row: AuthState }
	| { kind: "expired" }
	| { kind: "busy" };

/**
 * Takes the login for this request, or waits for the request that holds it:
 * a retry or a double tap gets that request's connection. `claim` takes an
 * unused, valid login; `read` reads it as it is.
 */
export async function takeLogin(
	claim: () => Promise<AuthState | undefined>,
	read: () => Promise<AuthState | undefined>,
	{ waitMs = RETRY_WAIT_MS, pollMs = 500 } = {},
): Promise<LoginTurn> {
	const deadline = Date.now() + waitMs;
	for (;;) {
		const claimed = await claim();
		if (claimed) return { kind: "claimed", row: claimed };
		const row = await read();
		if (!row) return { kind: "expired" };
		// Unused again (the other request's code exchange failed): claim it
		// while it is still valid. Used: its result, for a while.
		const gone = row.consumedAt
			? Date.now() - row.consumedAt.getTime() > RETRY_MINUTES * 60_000
			: row.expiresAt <= new Date();
		if (gone) return { kind: "expired" };
		if (row.connectionId) return { kind: "connected", row };
		if (Date.now() > deadline) return { kind: "busy" };
		await sleep(pollMs);
	}
}

export function bankRouter(
	deps: BankDeps = {
		config: () => readConfig(),
		prodConfig: () => readProdConfig(),
		demoConfig: () => readDemoConfig(),
	},
) {
	const client = (config: BankConfig) => bankClient(config, deps.fetcher);
	const allSetups = (): BankSetups => ({
		default: deps.config(),
		production: deps.prodConfig?.() ?? null,
		demo: deps.demoConfig?.() ?? null,
	});
	const budgetMs = deps.completeBudgetMs ?? COMPLETE_BUDGET_MS;
	// Per router, so a test's faked bank has its own.
	const lists = listCache();

	const requireUser: MiddlewareHandler<Env> = async (c, next) => {
		const me = await (deps.userId ?? sessionUser)(c.req.raw.headers);
		if (!me) return c.json({ error: "Unauthorized" }, 401);
		c.set("userId", me);
		await next();
	};

	const requireBank: MiddlewareHandler<Env> = async (c, next) => {
		const all = allSetups();
		if (!all.default && !all.production && !all.demo)
			return c.json(bad("not_configured", MSG.notConfigured), 503);
		const mine = setupsFor(all, c.get("userId"));
		if (!mine.default && !mine.production && !mine.demo)
			return c.json(bad("not_allowed", MSG.notAllowed), 403);
		c.set("setups", mine);
		await next();
	};

	const byState = (state: string) => eq(bankAuthStates.state, state);

	/** Takes an unused, unexpired login for this user; undefined otherwise. */
	const claim = async (me: string, state: string) =>
		(
			await db
				.update(bankAuthStates)
				.set({ consumedAt: new Date() })
				.where(
					and(
						byState(state),
						eq(bankAuthStates.userId, me),
						sql`${bankAuthStates.consumedAt} is null`,
						sql`${bankAuthStates.expiresAt} > now()`,
					),
				)
				.returning()
		)[0];

	/** What a used login has led to so far. */
	async function current(
		me: string,
		row: AuthState,
	): Promise<BankCompleteResponse | null> {
		if (!row.connectionId) return null;
		const connection = await connectionWire(me, row.connectionId);
		if (!connection) return null;
		return {
			connection,
			imported: row.imported,
			linked: row.linked,
			syncing: connection.syncing,
			warning: row.warning,
			summary: connection.syncing ? null : await userSummary(me),
		};
	}

	return (
		new Hono<Env>()
			.onError((err, c) => {
				if (err instanceof BankFailure)
					return c.json(
						bad(err.code, err.message),
						err.code === "rate_limited" ? 429 : 502,
					);
				if (err instanceof HTTPException && err.status < 500)
					return c.json(bad("bad_request", MSG.badRequest), 400);
				// Never the error itself: database errors quote merchant names.
				console.error(`bank request failed: ${err.name}`);
				return c.json(
					{
						error:
							"Something went wrong on our side. Please try again in a minute.",
					},
					500,
				);
			})
			// The bank sends the browser here without our session, so this only
			// hands `code` and `state` back to the app. The signed-in user finishes
			// in /complete, so nobody can be talked into filling another account.
			.get("/callback", async (c) => {
				const { state, code, error } = c.req.query();
				const pending = state
					? await db.query.bankAuthStates.findFirst({
							where: (s, { eq }) => eq(s.state, state),
						})
					: undefined;
				c.header("Cache-Control", "no-store");
				c.header("Referrer-Policy", "no-referrer");
				if (!pending || pending.expiresAt <= new Date()) {
					const back = new URL(pending?.returnUrl ?? APP_RETURN);
					back.search = "";
					back.searchParams.set("error", "expired");
					c.header("X-Content-Type-Options", "nosniff");
					c.header(
						"Content-Security-Policy",
						"default-src 'none'; style-src 'unsafe-inline'",
					);
					return c.html(expiredPage(back.toString()), 400);
				}
				const back = new URL(pending.returnUrl);
				back.searchParams.set("state", pending.state);
				if (code) back.searchParams.set("code", code);
				else back.searchParams.set("error", error ?? "not_approved");
				return c.redirect(back.toString(), 302);
			})
			.use("*", requireUser)
			.get("/connections", async (c) => {
				const me = c.get("userId");
				const mine = setupsFor(allSetups(), me);
				return c.json(
					{
						available: Boolean(mine.default || mine.production || mine.demo),
						connections: await listConnections(me),
					},
					200,
				);
			})
			.get("/banks", requireBank, async (c) => {
				const country = c.req.query("country") ?? "HU";
				if (!/^[A-Z]{2}$/.test(country))
					return c.json(bad("bad_request", MSG.badRequest), 400);
				const banks = await offers(c.get("setups"), country, client, lists);
				return c.json(
					{ banks: banks.map((o) => toListItem(o.bank, o.config)) },
					200,
				);
			})
			.post(
				"/connect",
				requireBank,
				zValidator("json", bankConnectSchema, (result, c) => {
					if (!result.success)
						return c.json(bad("bad_request", MSG.badRequest), 400);
				}),
				async (c) => {
					const me = c.get("userId");
					const { bank, country, returnUrl = APP_RETURN } = c.req.valid("json");
					if (!/^(moosa|exp):\/\//.test(returnUrl))
						return c.json(bad("bad_request", MSG.badRequest), 400);
					const offer = (
						await offers(c.get("setups"), country, client, lists)
					).find((o) => o.bank.name === bank);
					if (!offer)
						return c.json(bad("unknown_bank", "We don't know that bank."), 400);
					if (!allowedReturn(returnUrl, offer.config, me))
						return c.json(bad("bad_request", MSG.badRequest), 400);
					const match = offer.bank;
					const eb = client(offer.config);
					const seconds = Math.min(
						match.maximum_consent_validity ?? 10 * 86_400,
						MAX_CONSENT_SECONDS,
					);
					const state = randomUUID();
					// The test bank may sit under another country than the one asked.
					const { url } = await eb.startAuth({
						bank,
						country: match.country,
						state,
						validUntil: new Date(Date.now() + (seconds - 60) * 1000),
					});
					// Old logins, used or not, are no use to anyone.
					await db
						.delete(bankAuthStates)
						.where(
							sql`${bankAuthStates.expiresAt} < now() - interval '30 minutes'`,
						);
					await db.insert(bankAuthStates).values({
						state,
						userId: me,
						bank,
						country: match.country,
						returnUrl,
						setup: offer.setup,
						expiresAt: new Date(Date.now() + LOGIN_MINUTES * 60_000),
					});
					return c.json({ url }, 200);
				},
			)
			.post(
				"/complete",
				requireBank,
				zValidator("json", bankCompleteSchema, (result, c) => {
					if (!result.success)
						return c.json(bad("bad_request", MSG.badRequest), 400);
				}),
				async (c) => {
					const me = c.get("userId");
					const { code, state } = c.req.valid("json");
					const expired = () =>
						c.json(bad("login_expired", MSG.loginExpired), 400);
					const turn = await takeLogin(
						() => claim(me, state),
						() =>
							db.query.bankAuthStates.findFirst({
								where: (s, { and, eq }) =>
									and(eq(s.state, state), eq(s.userId, me)),
							}),
					);
					if (turn.kind === "expired") return expired();
					if (turn.kind === "busy")
						return c.json(bad("bank_unreachable", MSG.stillWorking), 502);
					// Sent again (a retry or a double tap): the current result.
					if (turn.kind === "connected") {
						const result = await current(me, turn.row);
						return result ? c.json(result, 201) : expired();
					}
					const pending = turn.row;
					const setup = asSetup(pending.setup);
					const config = c.get("setups")[setup];
					if (!config) {
						await db.delete(bankAuthStates).where(byState(state));
						return c.json(bad("not_allowed", MSG.notAllowed), 403);
					}

					const eb = client(config);
					let session: Awaited<ReturnType<BankClient["createSession"]>>;
					try {
						session = await eb.createSession(code);
					} catch (e) {
						// Not used up: the app may try again while the login is valid.
						await db
							.update(bankAuthStates)
							.set({ consumedAt: null })
							.where(byState(state));
						throw e;
					}
					if (!session.accounts?.length) {
						await db.delete(bankAuthStates).where(byState(state));
						return c.json(bad("no_accounts", MSG.noAccounts), 400);
					}
					const row = await saveSession(
						me,
						pending.bank,
						pending.country,
						session,
						setup,
					);
					await db
						.update(bankAuthStates)
						.set({ connectionId: row.id })
						.where(byState(state));

					type Outcome =
						| { ok: true; result: SyncResult }
						| { ok: false; error: unknown };
					const fetching: Promise<Outcome> = syncConnection(eb, row, {
						psu: psuFrom(c),
						first: true,
					}).then(
						(result) => ({ ok: true, result }),
						(error) => ({ ok: false, error }),
					);
					// Remembered for a repeated /complete, also after the budget.
					const recorded = fetching.then(async (o) => {
						const values = o.ok
							? { ...o.result, warning: null }
							: { warning: warningFor(o.error) };
						await db
							.update(bankAuthStates)
							.set(values)
							.where(byState(state))
							.catch(() => {});
						if (!o.ok && !(o.error instanceof BankFailure))
							console.error(
								`bank first fetch failed: ${o.error instanceof Error ? o.error.name : "error"}`,
							);
						return o;
					});
					let timer: NodeJS.Timeout | undefined;
					const outcome = await Promise.race([
						recorded,
						new Promise<null>((resolve) => {
							timer = setTimeout(() => resolve(null), budgetMs);
						}),
					]);
					clearTimeout(timer);

					if (!outcome) {
						const slow: BankCompleteResponse = {
							connection: await connectionWire(me, row.id),
							imported: 0,
							linked: 0,
							syncing: true,
							warning: null,
							summary: null,
						};
						return c.json(slow, 201);
					}
					// Connected either way; the first download can be retried.
					const done: BankCompleteResponse = {
						connection: await connectionWire(me, row.id),
						imported: outcome.ok ? outcome.result.imported : 0,
						linked: outcome.ok ? outcome.result.linked : 0,
						syncing: false,
						warning: outcome.ok ? null : warningFor(outcome.error),
						summary: await userSummary(me),
					};
					return c.json(done, 201);
				},
			)
			.post("/connections/:id/sync", requireBank, async (c) => {
				const me = c.get("userId");
				const id = idSchema.safeParse(c.req.param("id")).data;
				const row = id ? await getConnection(me, id) : undefined;
				if (!row) return c.json({ error: MSG.notFound }, 404);
				const config = c.get("setups")[asSetup(row.setup)];
				if (!config) return c.json(bad("not_allowed", MSG.notAllowed), 403);
				const { imported, linked } = await syncConnection(client(config), row, {
					psu: psuFrom(c),
				});
				return c.json(
					{ connection: await connectionWire(me, row.id), imported, linked },
					200,
				);
			})
			// No allow-list check: removing your own data must always work.
			.delete("/connections/:id", async (c) => {
				const id = idSchema.safeParse(c.req.param("id")).data;
				const row = id ? await getConnection(c.get("userId"), id) : undefined;
				if (!row) return c.json({ error: MSG.notFound }, 404);
				// The application it was made with, so the session ends at the bank.
				const config = allSetups()[asSetup(row.setup)];
				await deleteConnection(client(config ?? NO_CONFIG), row);
				return c.json({ ok: true }, 200);
			})
	);
}

export const bank = bankRouter();
