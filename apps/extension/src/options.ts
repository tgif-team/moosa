// Settings page (also the toolbar popup).

import { getSettings, saveSettings } from "./settings";

const enabled = document.getElementById("enabled") as HTMLInputElement;
const mockMode = document.getElementById("mockMode") as HTMLInputElement;
const form = document.getElementById("api-form") as HTMLFormElement;
const apiBaseUrl = document.getElementById("apiBaseUrl") as HTMLInputElement;
const status = document.getElementById("api-status") as HTMLElement;

function showStatus(text: string, ok = false): void {
	status.textContent = text;
	status.classList.toggle("ok", ok);
}

getSettings().then((s) => {
	enabled.checked = s.enabled;
	mockMode.checked = s.mockMode;
	apiBaseUrl.value = s.apiBaseUrl;
	if (s.mockMode)
		showStatus("Demo mode is on, so the server isn't used right now.");
});

enabled.addEventListener("change", () => {
	void saveSettings({ enabled: enabled.checked });
});

mockMode.addEventListener("change", () => {
	void saveSettings({ mockMode: mockMode.checked });
	showStatus(
		mockMode.checked
			? "Demo mode is on, so the server isn't used right now."
			: "",
	);
});

form.addEventListener("submit", async (event) => {
	event.preventDefault();
	let url: URL;
	try {
		url = new URL(apiBaseUrl.value.trim());
		if (!/^https?:$/.test(url.protocol)) throw new Error("protocol");
	} catch {
		showStatus(
			"That doesn't look like a web address. Try https://aibuilders.pasztormark.dev",
		);
		return;
	}
	const isLocal = url.hostname === "localhost" || url.hostname === "127.0.0.1";
	if (!isLocal) {
		// Ask for access to this one server only (optional host permission).
		const granted = await chrome.permissions.request({
			origins: [`${url.origin}/*`],
		});
		if (!granted) {
			showStatus("Not saved: MoosPause needs your OK to talk to that server.");
			return;
		}
	}
	const base = url.origin + url.pathname.replace(/\/+$/, "");
	await saveSettings({ apiBaseUrl: base });
	apiBaseUrl.value = base;
	showStatus("Saved.", true);
});
