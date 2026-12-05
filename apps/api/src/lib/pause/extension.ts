// Telling a MoosPause sign-in apart from the app's own (#142), without a table
// of its own. The extension signs in from its popup in desktop Chrome (or
// another Chromium browser such as Edge or Brave), so its session stores that
// browser's user agent. The app's sessions come from the phone ("Moosa/1
// CFNetwork/…" on iOS, okhttp on Android), and Moosa has no website to sign
// in to, so a desktop Chromium session is the extension.

/** True for a desktop Chromium browser's user agent. */
export function isExtensionAgent(
	userAgent: string | null | undefined,
): boolean {
	if (!userAgent) return false;
	if (!/\bChrome\/\d/.test(userAgent)) return false;
	// Chrome on a phone or tablet is not where the extension runs.
	return !/\bMobile\b|\bAndroid\b/.test(userAgent);
}

/** Is any of these sessions a live MoosPause sign-in? */
export function extensionSignedIn(
	sessions: readonly { userAgent: string | null; expiresAt: Date }[],
	now = new Date(),
): boolean {
	return sessions.some(
		(s) =>
			s.expiresAt.getTime() > now.getTime() && isExtensionAgent(s.userAgent),
	);
}
