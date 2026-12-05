export type Session = {
	token: string;
	email: string;
	name: string;
	apiBaseUrl: string;
};

const KEY = "session";

export async function getSession(): Promise<Session | null> {
	const stored = await chrome.storage.local.get(KEY);
	return (stored[KEY] as Session | undefined) ?? null;
}

export async function saveSession(s: Session): Promise<void> {
	await chrome.storage.local.set({ [KEY]: s });
}

export async function clearSession(): Promise<void> {
	await chrome.storage.local.remove(KEY);
}

export async function lockStorage(): Promise<void> {
	try {
		await chrome.storage.local.setAccessLevel?.({
			accessLevel: "TRUSTED_CONTEXTS",
		});
	} catch {}
}
