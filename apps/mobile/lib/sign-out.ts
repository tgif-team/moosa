import * as SecureStore from "expo-secure-store";
import { parseResponse } from "hono/client";
import { api } from "./api";
import { authClient } from "./auth-client";
import { leave } from "./sign-out-core";

// The one way out of the app: every sign-out button comes through here, so a
// signed-out phone stops getting the account's pushes.

/** This phone's push token, kept so signing out can drop it without asking. */
const PUSH_TOKEN_KEY = "push-token";

export async function rememberPushToken(token: string): Promise<void> {
	try {
		await SecureStore.setItemAsync(PUSH_TOKEN_KEY, token);
	} catch {
		// Registration still goes ahead.
	}
}

let leaving: Promise<void> | null = null;

export function signOut(): Promise<void> {
	leaving ??= leave({
		readToken: () => SecureStore.getItemAsync(PUSH_TOKEN_KEY),
		deleteToken: (token, signal) =>
			parseResponse(
				api.api["push-token"].$delete(
					{ json: { token } },
					// `init` replaces the client's own, so credentials is repeated.
					{ init: { credentials: "omit", signal } },
				),
			),
		signOut: () => authClient.signOut(),
	}).finally(() => {
		leaving = null;
	});
	return leaving;
}
