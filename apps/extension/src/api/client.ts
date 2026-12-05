// Pause API client: the only file that talks to the Moosa server.
// Runs in the background service worker (not in shop pages), so requests are
// not subject to the shop's CORS or mixed-content rules.

import { API_TIMEOUT_MS } from "../config";
import {
	clearSession,
	getSession,
	type Session,
	saveSession,
} from "../session";
import type { Settings } from "../settings";
import type {
	Alignment,
	CreateGoal,
	Goal,
	PurchaseCheckRequest,
	PurchaseCheckResponse,
	Reflection,
} from "./types";

export class ApiError extends Error {
	constructor(
		public status: number,
		message = `Moosa API ${status}`,
	) {
		super(message);
	}
}

export async function getAuthHeaders(
	settings: Settings,
): Promise<Record<string, string>> {
	const session = await getSession();
	return session && session.apiBaseUrl === settings.apiBaseUrl
		? { authorization: `Bearer ${session.token}` }
		: {};
}

type AuthResponse = { token?: string; user: { email: string; name: string } };

async function authenticate(
	settings: Settings,
	path: string,
	body: unknown,
): Promise<Session> {
	const res = await fetch(new URL(path, settings.apiBaseUrl), {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify(body),
		signal: AbortSignal.timeout(API_TIMEOUT_MS),
	});
	const json = (await res.json().catch(() => ({}))) as Partial<AuthResponse> & {
		message?: string;
	};
	if (!res.ok) {
		throw new ApiError(res.status, json.message ?? `Moosa API ${res.status}`);
	}
	const token = res.headers.get("set-auth-token") ?? json.token;
	if (!token || !json.user) throw new Error("Unexpected sign-in response");
	const session = {
		token,
		email: json.user.email,
		name: json.user.name,
		apiBaseUrl: settings.apiBaseUrl,
	};
	await saveSession(session);
	return session;
}

export const signIn = (settings: Settings, email: string, password: string) =>
	authenticate(settings, "/api/auth/sign-in/email", { email, password });

export const signUp = (
	settings: Settings,
	name: string,
	email: string,
	password: string,
) =>
	authenticate(settings, "/api/auth/sign-up/email", { name, email, password });

export async function signOut(settings: Settings): Promise<void> {
	try {
		await request(settings, "POST", "/api/auth/sign-out", {});
	} catch {}
	await clearSession();
}

export async function getGoals(settings: Settings): Promise<Goal[]> {
	const res = await request(settings, "GET", "/api/goals");
	return (await res.json()) as Goal[];
}

export async function draftGoals(
	settings: Settings,
	text: string,
): Promise<{ goals: CreateGoal[] } | { followUp: string }> {
	const res = await request(settings, "POST", "/api/goals/draft", { text });
	return (await res.json()) as { goals: CreateGoal[] } | { followUp: string };
}

export async function saveGoal(
	settings: Settings,
	goal: CreateGoal,
): Promise<Goal> {
	const res = await request(settings, "POST", "/api/goals", goal);
	return (await res.json()) as Goal;
}

export async function deleteGoal(
	settings: Settings,
	id: string,
): Promise<void> {
	await request(settings, "DELETE", `/api/goals/${encodeURIComponent(id)}`);
}

async function requireSession(settings: Settings): Promise<void> {
	if (!("authorization" in (await getAuthHeaders(settings)))) {
		throw new ApiError(401, "signed out");
	}
}

export async function createPurchaseCheck(
	settings: Settings,
	body: PurchaseCheckRequest,
): Promise<PurchaseCheckResponse> {
	if (settings.mockMode) return mockPurchaseCheck(body);
	await requireSession(settings);
	const res = await request(settings, "POST", "/api/purchase-check", body);
	const data = (await res.json()) as PurchaseCheckResponse;
	if (
		!data ||
		typeof data.checkId !== "string" ||
		typeof data.question !== "string"
	) {
		throw new Error("Unexpected purchase-check response");
	}
	return data;
}

export async function sendReflection(
	settings: Settings,
	body: Reflection,
): Promise<void> {
	if (settings.mockMode) {
		console.debug("[MoosPause] demo mode, reflection not sent", body);
		return;
	}
	await requireSession(settings);
	await request(
		settings,
		"POST",
		`/api/purchase-check/${encodeURIComponent(body.checkId)}/reflection`,
		body,
	);
}

async function request(
	settings: Settings,
	method: string,
	path: string,
	body?: unknown,
): Promise<Response> {
	const res = await fetch(new URL(path, settings.apiBaseUrl).toString(), {
		method,
		headers: {
			...(body === undefined ? {} : { "content-type": "application/json" }),
			...(await getAuthHeaders(settings)),
		},
		body: body === undefined ? undefined : JSON.stringify(body),
		signal: AbortSignal.timeout(API_TIMEOUT_MS),
	});
	if (res.status === 401) await clearSession();
	if (!res.ok) throw new ApiError(res.status);
	return res;
}

// ---------------------------------------------------------------------------
// Mock mode: simple keyword rules so the whole flow is demoable offline.

type MockRule = {
	words: string[];
	alignment: Alignment;
	goalWords?: string;
	question: string;
};

const MOCK_RULES: MockRule[] = [
	{
		words: [
			"protein",
			"whey",
			"fehérje",
			"gym",
			"edzés",
			"dumbbell",
			"súlyzó",
			"yoga",
			"jóga",
			"running shoe",
			"futócipő",
			"resistance band",
		],
		alignment: "aligned",
		goalWords: "your fitness goal",
		question: "Nice pick. Will you stick with the habit?",
	},
	{
		words: ["book", "könyv", "course", "tanfolyam", "notebook", "füzet"],
		alignment: "aligned",
		goalWords: "your learning goal",
		question: "Good one. When will you start?",
	},
	{
		words: [
			"pizza",
			"burger",
			"kebab",
			"gyros",
			"fast food",
			"takeaway",
			"couch",
			"sofa",
			"kanapé",
			"armchair",
			"fotel",
		],
		alignment: "off_goal",
		question: "Do you want this right now? If so, go for it.",
	},
];

const MOCK_NEUTRAL_QUESTION = "What makes this the right buy for you today?";

async function mockPurchaseCheck(
	body: PurchaseCheckRequest,
): Promise<PurchaseCheckResponse> {
	// A short delay so the loading state is visible in demos.
	await new Promise((resolve) => setTimeout(resolve, 600));
	const haystack = [body.pageTitle, ...body.items.map((i) => i.name)]
		.join(" ")
		.toLowerCase();
	const rule = MOCK_RULES.find((r) =>
		r.words.some((w) => haystack.includes(w)),
	);
	const checkId = crypto.randomUUID();
	if (!rule)
		return {
			checkId,
			alignment: "neutral",
			question: MOCK_NEUTRAL_QUESTION,
			goalWords: null,
		};
	return {
		checkId,
		alignment: rule.alignment,
		question: rule.question,
		goalWords: rule.goalWords ?? null,
	};
}
