// Settings page (also the toolbar popup).

import {
	ApiError,
	deleteGoal,
	draftGoals,
	getGoals,
	saveGoal,
	signIn,
	signOut,
	signUp,
} from "./api/client";
import type { Goal } from "./api/types";
import { clearSession, getSession } from "./session";
import { getSettings, type Settings, saveSettings } from "./settings";

const enabled = document.getElementById("enabled") as HTMLInputElement;
const mockMode = document.getElementById("mockMode") as HTMLInputElement;
const showReasons = document.getElementById("showReasons") as HTMLInputElement;
const form = document.getElementById("api-form") as HTMLFormElement;
const apiBaseUrl = document.getElementById("apiBaseUrl") as HTMLInputElement;
const status = document.getElementById("api-status") as HTMLElement;
const authForm = document.getElementById("auth-form") as HTMLFormElement;
const authEmail = document.getElementById("auth-email") as HTMLInputElement;
const authPassword = document.getElementById(
	"auth-password",
) as HTMLInputElement;
const authName = document.getElementById("auth-name") as HTMLInputElement;
const nameField = document.getElementById("auth-name-field") as HTMLElement;
const authSubmit = document.getElementById("auth-submit") as HTMLButtonElement;
const authToggle = document.getElementById("auth-toggle") as HTMLButtonElement;
const authError = document.getElementById("auth-error") as HTMLElement;
const signedInView = document.getElementById("signed-in") as HTMLElement;
const who = document.getElementById("who") as HTMLElement;
const signOutButton = document.getElementById("sign-out") as HTMLButtonElement;
const finishCard = document.getElementById("finish-card") as HTMLElement;
const goalText = document.getElementById("goal-text") as HTMLTextAreaElement;
const goalSubmit = document.getElementById("goal-submit") as HTMLButtonElement;
const goalsCard = document.getElementById("goals-card") as HTMLElement;
const goalList = document.getElementById("goal-list") as HTMLUListElement;
const accountStatus = document.getElementById("account-status") as HTMLElement;

let mode: "signin" | "signup" = "signin";

function showStatus(text: string, ok = false): void {
	status.textContent = text;
	status.classList.toggle("ok", ok);
}

function errorText(err: unknown): string {
	return err instanceof ApiError ? err.message : "Can't reach Moosa right now.";
}

async function currentSettings(): Promise<Settings | null> {
	const settings = await getSettings();
	const session = await getSession();
	return session?.apiBaseUrl === settings.apiBaseUrl ? settings : null;
}

async function fail(err: unknown): Promise<void> {
	if (err instanceof ApiError && err.status === 401) return render();
	accountStatus.textContent = errorText(err);
}

function setMode(next: "signin" | "signup"): void {
	mode = next;
	const signup = next === "signup";
	nameField.hidden = !signup;
	authName.required = signup;
	authSubmit.textContent = signup ? "Create account" : "Sign in";
	authToggle.textContent = signup
		? "I already have an account"
		: "Create an account";
	authError.textContent = "";
}

function renderGoals(goals: Goal[]): void {
	finishCard.hidden = goals.length > 0;
	goalsCard.hidden = goals.length === 0;
	goalList.replaceChildren(
		...goals.map((goal) => {
			const item = document.createElement("li");
			const label = document.createElement("span");
			label.textContent = goal.originalWords;
			const remove = document.createElement("button");
			remove.type = "button";
			remove.className = "secondary";
			remove.textContent = "Remove";
			remove.setAttribute("aria-label", `Remove ${goal.originalWords}`);
			remove.addEventListener("click", () => {
				void removeGoal(goal.id);
			});
			item.append(label, remove);
			return item;
		}),
	);
}

async function loadGoals(settings: Settings): Promise<void> {
	try {
		renderGoals(await getGoals(settings));
	} catch (err) {
		await fail(err);
	}
}

async function removeGoal(id: string): Promise<void> {
	const settings = await currentSettings();
	if (!settings) return render();
	try {
		await deleteGoal(settings, id);
		await render();
	} catch (err) {
		await fail(err);
	}
}

async function render(): Promise<void> {
	const settings = await getSettings();
	const session = await getSession();
	const signedIn = session?.apiBaseUrl === settings.apiBaseUrl;
	authForm.hidden = signedIn;
	signedInView.hidden = !signedIn;
	accountStatus.textContent = "";
	if (!signedIn || !session) return;
	who.textContent = `Signed in as ${session.name} (${session.email})`;
	await loadGoals(settings);
}

getSettings().then((s) => {
	enabled.checked = s.enabled;
	mockMode.checked = s.mockMode;
	showReasons.checked = s.showReasons;
	apiBaseUrl.value = s.apiBaseUrl;
	if (s.mockMode)
		showStatus("Demo mode is on, so the server isn't used right now.");
});

void render();

enabled.addEventListener("change", () => {
	void saveSettings({ enabled: enabled.checked });
});

showReasons.addEventListener("change", () => {
	void saveSettings({ showReasons: showReasons.checked });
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
	await clearSession();
	await saveSettings({ apiBaseUrl: base });
	apiBaseUrl.value = base;
	showStatus("Saved.", true);
	await render();
});

authToggle.addEventListener("click", () =>
	setMode(mode === "signin" ? "signup" : "signin"),
);

authForm.addEventListener("submit", async (event) => {
	event.preventDefault();
	const settings = await getSettings();
	authError.textContent = "";
	authSubmit.disabled = true;
	try {
		if (mode === "signup") {
			await signUp(
				settings,
				authName.value.trim(),
				authEmail.value.trim(),
				authPassword.value,
			);
		} else {
			await signIn(settings, authEmail.value.trim(), authPassword.value);
		}
		authPassword.value = "";
		await render();
	} catch (err) {
		authError.textContent = errorText(err);
	} finally {
		authSubmit.disabled = false;
	}
});

signOutButton.addEventListener("click", async () => {
	await signOut(await getSettings());
	await render();
});

goalSubmit.addEventListener("click", async () => {
	const settings = await currentSettings();
	if (!settings) return render();
	const text = goalText.value.trim();
	if (!text) {
		accountStatus.textContent = "Write one sentence first.";
		return;
	}
	goalSubmit.disabled = true;
	accountStatus.textContent = "";
	try {
		const drafted = await draftGoals(settings, text);
		if ("followUp" in drafted) {
			accountStatus.textContent = drafted.followUp;
			return;
		}
		for (const goal of drafted.goals) await saveGoal(settings, goal);
		goalText.value = "";
		await render();
	} catch (err) {
		await fail(err);
	} finally {
		goalSubmit.disabled = false;
	}
});
