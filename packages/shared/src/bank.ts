import { z } from "zod";
import { idSchema } from "./common";
import { habitSummarySchema } from "./import";

/**
 * Bank connection (#46). Flow: POST /api/bank/connect gives the bank's login
 * URL; the bank returns to the app with `code` and `state`; the app sends both
 * to POST /api/bank/complete.
 */

const isoDateTime = z.iso.datetime({ offset: true });

export const bankConnectSchema = z.object({
	/** A name from GET /api/bank/banks. */
	bank: z.string().trim().min(1).max(100),
	country: z
		.string()
		.regex(/^[A-Z]{2}$/)
		.default("HU"),
	/** Where the bank login returns to. Defaults to moosa://bank. */
	returnUrl: z.string().max(500).optional(),
});
export type BankConnect = z.input<typeof bankConnectSchema>;

export const bankCompleteSchema = z.object({
	code: z.string().min(1).max(2000),
	state: z.string().min(1).max(100),
});
export type BankComplete = z.infer<typeof bankCompleteSchema>;

export const bankConnectionSchema = z.object({
	id: idSchema,
	bank: z.string(),
	country: z.string(),
	/** "expired" means the user has to connect again. */
	status: z.enum(["active", "expired"]),
	validUntil: isoDateTime,
	lastSyncedAt: isoDateTime.nullable(),
	accounts: z.array(
		z.object({ last4: z.string(), currency: z.string().nullable() }),
	),
	/** True while the first fetch is still running in the background. */
	syncing: z.boolean(),
});
export type BankConnection = z.infer<typeof bankConnectionSchema>;

/** One bank in GET /api/bank/banks. */
export const bankListItemSchema = z.object({
	/** Send this name to POST /api/bank/connect. */
	name: z.string(),
	country: z.string(),
	/** The bank's logo URL from Enable Banking, if any. */
	logo: z.string().nullable(),
	/** Enable Banking's test bank (sandbox only): show a "test bank" note. */
	sandbox: z.boolean(),
});
export type BankListItem = z.infer<typeof bankListItemSchema>;

export const bankListResponseSchema = z.object({
	/** In sandbox the test bank comes first. */
	banks: z.array(bankListItemSchema),
});
export type BankListResponse = z.infer<typeof bankListResponseSchema>;

/** POST /api/bank/connect: open this URL for the bank login. */
export const bankConnectResponseSchema = z.object({ url: z.string() });
export type BankConnectResponse = z.infer<typeof bankConnectResponseSchema>;

/** POST /api/bank/complete (201). Sending the same state again is safe. */
export const bankCompleteResponseSchema = z.object({
	connection: bankConnectionSchema.nullable(),
	/** New purchases saved. */
	imported: z.number().int().min(0),
	/** Purchases we already had (e.g. from a statement), matched, not copied. */
	linked: z.number().int().min(0),
	/**
	 * The first fetch took too long and continues in the background: poll
	 * GET /api/bank/connections until `syncing` is false, then read
	 * GET /api/import/summary.
	 */
	syncing: z.boolean(),
	/** Connected, but the fetch failed for now. Safe to show. */
	warning: z.string().nullable(),
	/** Over all of the user's purchases; null while syncing. */
	summary: habitSummarySchema.nullable(),
});
export type BankCompleteResponse = z.infer<typeof bankCompleteResponseSchema>;

/** POST /api/bank/connections/:id/sync. */
export const bankSyncResponseSchema = z.object({
	connection: bankConnectionSchema.nullable(),
	imported: z.number().int().min(0),
	linked: z.number().int().min(0),
});
export type BankSyncResponse = z.infer<typeof bankSyncResponseSchema>;

export const bankConnectionsResponseSchema = z.object({
	/** False: hide the button. Not configured, or not allowed for this user. */
	available: z.boolean(),
	connections: z.array(bankConnectionSchema),
});
export type BankConnectionsResponse = z.infer<
	typeof bankConnectionsResponseSchema
>;

export const bankErrorSchema = z.object({
	code: z.enum([
		"bad_request",
		"not_configured",
		"not_allowed",
		"unknown_bank",
		"login_expired",
		"no_accounts",
		"session_expired",
		"rate_limited",
		"bank_unreachable",
	]),
	/** Safe to show to the user. */
	error: z.string(),
});
export type BankError = z.infer<typeof bankErrorSchema>;
