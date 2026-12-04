// User settings, stored in chrome.storage.sync.

export type Settings = {
	enabled: boolean;
	apiBaseUrl: string;
	/** Answer from built-in keyword rules instead of the server (works offline). */
	mockMode: boolean;
};

export const DEFAULT_API_BASE_URL = "http://localhost:3001";

/** Mock mode stays on by default until the purchase-check server route exists. */
export const DEFAULT_MOCK_MODE = true;

export const DEFAULT_SETTINGS: Settings = {
	enabled: true,
	apiBaseUrl: DEFAULT_API_BASE_URL,
	mockMode: DEFAULT_MOCK_MODE,
};

export async function getSettings(): Promise<Settings> {
	const stored = await chrome.storage.sync.get(DEFAULT_SETTINGS);
	return { ...DEFAULT_SETTINGS, ...(stored as Partial<Settings>) };
}

export async function saveSettings(patch: Partial<Settings>): Promise<void> {
	await chrome.storage.sync.set(patch);
}
