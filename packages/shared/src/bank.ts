import { z } from "zod";
import { idSchema } from "./common";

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
});
export type BankConnection = z.infer<typeof bankConnectionSchema>;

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
