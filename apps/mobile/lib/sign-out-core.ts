// Signing out, without the phone's modules so it can be tested in Node.
// sign-out.ts plugs in SecureStore, the API and the auth client.

/** How long signing out waits for the server to drop this phone's token. */
export const DROP_TOKEN_TIMEOUT_MS = 3000;

export type SignOutSteps = {
	readToken: () => Promise<string | null>;
	deleteToken: (token: string, signal: AbortSignal) => Promise<unknown>;
	signOut: () => Promise<unknown>;
};

/**
 * Drops this phone's push token, then signs out. The token goes first, while
 * the session still counts. Signing out happens even without a token, offline
 * or when the server is slow. Never throws.
 */
export async function leave(
	steps: SignOutSteps,
	timeoutMs = DROP_TOKEN_TIMEOUT_MS,
): Promise<void> {
	const abort = new AbortController();
	let timer: ReturnType<typeof setTimeout> | undefined;
	const timeout = new Promise<void>((resolve) => {
		timer = setTimeout(() => {
			abort.abort();
			resolve();
		}, timeoutMs);
	});
	const drop = (async () => {
		const token = await steps.readToken();
		if (token && !abort.signal.aborted)
			await steps.deleteToken(token, abort.signal);
	})().catch(() => {});
	await Promise.race([drop, timeout]);
	clearTimeout(timer);
	try {
		await steps.signOut();
	} catch {
		// The auth client clears the phone before it asks the server.
	}
}
