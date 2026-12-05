import type { BankListItem } from "@moosa/shared";
import * as Linking from "expo-linking";
import * as WebBrowser from "expo-web-browser";
import { onboardingApi } from "./api";
import {
	type AuthReturn,
	authOutcome,
	type BankOutcome,
	bankProblem,
	resolveComplete,
} from "./bank";
import { finishOnce, markHandled, takeReturn } from "./bank-return";

// One bank login, from the request to the bank's own page to the first
// purchases (#46). Shared by onboarding's head-start step and Settings →
// Connections → Bank (#142), so both connect the same way.

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export type BankLoginHooks = {
	/** The screen went away: stop waiting. */
	cancelled: () => boolean;
	/** The login came back with a code: its purchases are being read. */
	onReading?: () => void;
	/** The first fetch runs long and continues in the background. */
	onSlow?: () => void;
};

// The bank login window is open: a return through the link waits for it.
let windowOpen = false;

/** True while the bank's login window is open. */
export function bankLoginOpen(): boolean {
	return windowOpen;
}

/**
 * Finishes a login that came back, through the login window or the
 * moosa://bank link. Each login is finished once, whichever arrives first.
 */
export async function finishBankLogin(
	r: AuthReturn,
	hooks: BankLoginHooks,
): Promise<BankOutcome> {
	markHandled(r.state);
	if (r.kind === "problem") return { kind: "problem", problem: r.problem };
	hooks.onReading?.();
	const { code, state } = r;
	return finishOnce(state, async () =>
		resolveComplete(await onboardingApi.completeBank(code, state), {
			connections: onboardingApi.bankConnections,
			summary: onboardingApi.importSummary,
			sleep,
			cancelled: hooks.cancelled,
			onSyncing: hooks.onSlow,
		}),
	);
}

/**
 * Starts the login at the picked bank and finishes it. Null when the screen
 * went away before the bank's page opened.
 */
export async function loginToBank(
	bank: Pick<BankListItem, "name" | "country">,
	hooks: BankLoginHooks,
): Promise<BankOutcome | null> {
	// moosa://bank in a build, exp://…/--/bank in Expo Go.
	const returnUrl = Linking.createURL("bank");
	const res = await onboardingApi.connectBank({
		bank: bank.name,
		country: bank.country,
		returnUrl,
	});
	if (hooks.cancelled()) return null;
	if (!res.ok)
		return { kind: "problem", problem: bankProblem(res.status, res.body) };
	windowOpen = true;
	let outcome: AuthReturn;
	try {
		const result = await WebBrowser.openAuthSessionAsync(
			res.data.url,
			returnUrl,
			// No shared cookies with the browser, and no "wants to use … to sign in" prompt on iOS.
			{ preferEphemeralSession: true },
		);
		outcome = authOutcome(result);
	} catch {
		outcome = { kind: "problem", problem: "failed", state: null };
	}
	windowOpen = false;
	// On some phones the link reaches the app and the window only closes.
	const viaLink = takeReturn();
	if (viaLink && outcome.kind === "problem") outcome = viaLink;
	return finishBankLogin(outcome, hooks);
}
