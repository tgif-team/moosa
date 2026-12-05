import { randomUUID } from "node:crypto";
import { zValidator } from "@hono/zod-validator";
import { and, bankAuthStates, db, eq } from "@moosa/db";
import {
	type BankError,
	bankCompleteSchema,
	bankConnectSchema,
	idSchema,
} from "@moosa/shared";
import { Hono, type MiddlewareHandler } from "hono";
import { HTTPException } from "hono/http-exception";
import { auth } from "../auth";
import {
	type BankConfig,
	BankFailure,
	bankClient,
	mayConnect,
	readConfig,
} from "../lib/bank/client";
import { psuFrom } from "../lib/bank/refresh";
import {
	connectionWire,
	deleteConnection,
	getConnection,
	listConnections,
	saveSession,
	syncConnection,
} from "../lib/bank/store";

/**
 * Bank connection (#46) through Enable Banking. Read-only: no payments.
 * Shapes: packages/shared/src/bank.ts.
 */

const APP_RETURN = "moosa://bank";
const LOGIN_MINUTES = 10;
const MAX_CONSENT_SECONDS = 90 * 86_400;

const bad = (code: BankError["code"], error: string): BankError => ({
	code,
	error,
});

const MSG = {
	badRequest: "Something about that request wasn't right. Please try again.",
	notConfigured: "Connecting a bank isn't available yet.",
	notAllowed: "Connecting a bank isn't open for this account yet.",
	loginExpired: "That bank login is no longer valid. Please start again.",
	notFound: "Bank connection not found",
} as const;

type Env = { Variables: { userId: string; config: BankConfig } };

export type BankDeps = {
	/** SEAM: tests inject their own settings and a faked Enable Banking. */
	config: () => BankConfig | null;
	fetcher?: typeof fetch;
};

// Expo Go returns through exp://, which any dev server can claim: test banks only.
const allowedReturn = (url: string, config: BankConfig) =>
	url.startsWith("moosa://") || (config.sandbox && url.startsWith("exp://"));

export function bankRouter(deps: BankDeps = { config: () => readConfig() }) {
	const client = (config: BankConfig) => bankClient(config, deps.fetcher);

	const requireUser: MiddlewareHandler<Env> = async (c, next) => {
		const session = await auth.api.getSession({ headers: c.req.raw.headers });
		if (!session) return c.json({ error: "Unauthorized" }, 401);
		c.set("userId", session.user.id);
		await next();
	};

	const requireBank: MiddlewareHandler<Env> = async (c, next) => {
		const config = deps.config();
		if (!config) return c.json(bad("not_configured", MSG.notConfigured), 503);
		if (!mayConnect(config, c.get("userId")))
			return c.json(bad("not_allowed", MSG.notAllowed), 403);
		c.set("config", config);
		await next();
	};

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
				if (!pending) return c.text(MSG.loginExpired, 400);
				const back = new URL(pending.returnUrl);
				back.searchParams.set("state", pending.state);
				if (code) back.searchParams.set("code", code);
				else back.searchParams.set("error", error ?? "not_approved");
				c.header("Cache-Control", "no-store");
				c.header("Referrer-Policy", "no-referrer");
				return c.redirect(back.toString(), 302);
			})
			.use("*", requireUser)
			.get("/connections", async (c) => {
				const me = c.get("userId");
				const config = deps.config();
				return c.json(
					{
						available: Boolean(config && mayConnect(config, me)),
						connections: await listConnections(me),
					},
					200,
				);
			})
			.get("/banks", requireBank, async (c) => {
				const country = c.req.query("country") ?? "HU";
				if (!/^[A-Z]{2}$/.test(country))
					return c.json(bad("bad_request", MSG.badRequest), 400);
				const banks = await client(c.get("config")).banks(country);
				return c.json(
					{
						banks: banks.map((b) => b.name).sort((a, b) => a.localeCompare(b)),
					},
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
					const config = c.get("config");
					const { bank, country, returnUrl = APP_RETURN } = c.req.valid("json");
					if (!allowedReturn(returnUrl, config))
						return c.json(bad("bad_request", MSG.badRequest), 400);
					const eb = client(config);
					const match = (await eb.banks(country)).find((b) => b.name === bank);
					if (!match)
						return c.json(bad("unknown_bank", "We don't know that bank."), 400);
					const seconds = Math.min(
						match.maximum_consent_validity ?? 10 * 86_400,
						MAX_CONSENT_SECONDS,
					);
					const state = randomUUID();
					const { url } = await eb.startAuth({
						bank,
						country,
						state,
						validUntil: new Date(Date.now() + (seconds - 60) * 1000),
					});
					await db.insert(bankAuthStates).values({
						state,
						userId: c.get("userId"),
						bank,
						country,
						returnUrl,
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
					// Deleting while reading makes the state single use.
					const [pending] = await db
						.delete(bankAuthStates)
						.where(
							and(
								eq(bankAuthStates.state, state),
								eq(bankAuthStates.userId, me),
							),
						)
						.returning();
					if (!pending || pending.expiresAt <= new Date())
						return c.json(bad("login_expired", MSG.loginExpired), 400);
					const eb = client(c.get("config"));
					const session = await eb.createSession(code);
					if (!session.accounts?.length)
						return c.json(
							bad("no_accounts", "The bank didn't share any account."),
							400,
						);
					const row = await saveSession(
						me,
						pending.bank,
						pending.country,
						session,
					);
					let imported = 0;
					let warning: string | null = null;
					try {
						imported = await syncConnection(eb, row, { psu: psuFrom(c) });
					} catch (e) {
						// Connected; the first download can be retried.
						if (!(e instanceof BankFailure)) throw e;
						warning = e.message;
					}
					return c.json(
						{
							connection: await connectionWire(me, row.id),
							imported,
							warning,
						},
						201,
					);
				},
			)
			.post("/connections/:id/sync", requireBank, async (c) => {
				const me = c.get("userId");
				const id = idSchema.safeParse(c.req.param("id")).data;
				const row = id ? await getConnection(me, id) : undefined;
				if (!row) return c.json({ error: MSG.notFound }, 404);
				const imported = await syncConnection(client(c.get("config")), row, {
					psu: psuFrom(c),
				});
				return c.json(
					{ connection: await connectionWire(me, row.id), imported },
					200,
				);
			})
			// No allow-list check: removing your own data must always work.
			.delete("/connections/:id", async (c) => {
				const id = idSchema.safeParse(c.req.param("id")).data;
				const row = id ? await getConnection(c.get("userId"), id) : undefined;
				if (!row) return c.json({ error: MSG.notFound }, 404);
				const config = deps.config();
				await deleteConnection(
					config
						? client(config)
						: bankClient({
								appId: "",
								privateKey: "",
								redirectUrl: "",
								sandbox: false,
								allowedUserIds: [],
							}),
					row,
				);
				return c.json({ ok: true }, 200);
			})
	);
}

export const bank = bankRouter();
