import { Hono } from "hono";
import { auth } from "../auth";
import {
	cancelDeletion,
	type DeletionDeps,
	type PendingDeletion,
	pendingDeletion,
	requestDeletion,
} from "../lib/account-deletion";

/**
 * Delete my data (#120), always for the signed-in user only:
 * - GET    /deletion  whether a deletion is waiting, and when it happens
 * - POST   /deletion  asks for it: banks ended, pushes stopped, signed out;
 *                     the account is deleted after the grace period
 * - DELETE /deletion  undo while it is still waiting
 * The deletion itself: lib/account-deletion.ts (sweepDeletions).
 */

export type AccountDeps = DeletionDeps & {
	/** SEAM: tests sign in without a session cookie. */
	userId?: (headers: Headers) => Promise<string | null>;
	/** SEAM: tests set the clock. */
	now?: () => Date;
};

export type DeletionWire = {
	requestedAt: string;
	deleteAt: string;
	/** Bank connections ended by the request; they stay ended after an undo. */
	banksEnded: number;
};

const sessionUser = async (headers: Headers) =>
	(await auth.api.getSession({ headers }))?.user.id ?? null;

const toWire = (d: PendingDeletion): DeletionWire => ({
	requestedAt: d.requestedAt.toISOString(),
	deleteAt: d.deleteAt.toISOString(),
	banksEnded: d.banksEnded,
});

export function accountRouter(deps: AccountDeps = {}) {
	const signedIn = (headers: Headers) => (deps.userId ?? sessionUser)(headers);
	const signInFirst = { error: "Sign in first." } as const;

	return new Hono()
		.get("/deletion", async (c) => {
			const me = await signedIn(c.req.raw.headers);
			if (!me) return c.json(signInFirst, 401);
			const row = await pendingDeletion(me);
			return c.json({ deletion: row ? toWire(row) : null }, 200);
		})
		.post("/deletion", async (c) => {
			const me = await signedIn(c.req.raw.headers);
			if (!me) return c.json(signInFirst, 401);
			const { deletion, bank } = await requestDeletion(
				me,
				deps,
				deps.now?.() ?? new Date(),
			);
			return c.json({ deletion: toWire(deletion), bank }, 201);
		})
		.delete("/deletion", async (c) => {
			const me = await signedIn(c.req.raw.headers);
			if (!me) return c.json(signInFirst, 401);
			await cancelDeletion(me);
			return c.json({ deletion: null }, 200);
		});
}

export const account = accountRouter();
