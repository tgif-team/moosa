import type { AuthReturn } from "./bank";

// Hands a bank login's return from app/bank.tsx (the deep-link fallback) to
// the purchases step, and makes sure one login is finished once. Normally
// openAuthSessionAsync catches the return itself; on some phones the OS also
// (or only) opens moosa://bank in the app. Whichever arrives, the purchases
// step finishes it, and a login it already handled is never handled again.

type Listener = () => void;

const listeners = new Set<Listener>();
const handled = new Set<string>();
const completions = new Map<string, Promise<unknown>>();
let delivered: AuthReturn | null = null;

/** app/bank.tsx: a login came back through the link. */
export function deliverReturn(r: AuthReturn): void {
	if (r.state && handled.has(r.state)) return;
	delivered = r;
	for (const l of listeners) l();
}

/** Takes the waiting return, if the step hasn't handled that login yet. */
export function takeReturn(): AuthReturn | null {
	const r = delivered;
	delivered = null;
	if (r?.state && handled.has(r.state)) return null;
	return r;
}

/** The step is handling this login now: later copies of it are dropped. */
export function markHandled(state: string | null): void {
	if (state) handled.add(state);
}

export function onReturn(listener: Listener): () => void {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}

/**
 * Runs `finish` once per login state and shares the result, so the auth
 * session and the deep link never complete the same login twice.
 */
export function finishOnce<T>(
	state: string,
	finish: () => Promise<T>,
): Promise<T> {
	const running = completions.get(state) as Promise<T> | undefined;
	if (running) return running;
	const next = finish();
	completions.set(state, next);
	return next;
}

/** Tests only. */
export function resetBankReturn(): void {
	listeners.clear();
	handled.clear();
	completions.clear();
	delivered = null;
}
