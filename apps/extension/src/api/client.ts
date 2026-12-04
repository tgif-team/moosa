// MoosPause API client: the only file that talks to the Moosa server.
// Runs in the background service worker (not in shop pages), so requests are
// not subject to the shop's CORS or mixed-content rules.

import { API_TIMEOUT_MS } from "../config";
import type { Settings } from "../settings";
import type {
	Alignment,
	PurchaseCheckRequest,
	PurchaseCheckResponse,
	ReflectionRequest,
} from "./types";

/**
 * AUTH: returns the headers that authenticate the user against the Moosa API.
 * Empty for now; wire the real session/token in here and nowhere else.
 */
export async function getAuthHeaders(): Promise<Record<string, string>> {
	return {};
}

export async function createPurchaseCheck(
	settings: Settings,
	body: PurchaseCheckRequest,
): Promise<PurchaseCheckResponse> {
	if (settings.mockMode) return mockPurchaseCheck(body);
	const res = await post(settings, "/api/purchase-check", body);
	const data = (await res.json()) as PurchaseCheckResponse;
	if (
		!data ||
		typeof data.id !== "string" ||
		typeof data.question !== "string"
	) {
		throw new Error("Unexpected purchase-check response");
	}
	return data;
}

export async function sendReflection(
	settings: Settings,
	id: string,
	body: ReflectionRequest,
): Promise<void> {
	if (settings.mockMode || id.startsWith("mock-")) {
		console.debug("[MoosPause] mock reflection saved", id, body);
		return;
	}
	await post(
		settings,
		`/api/purchase-check/${encodeURIComponent(id)}/reflection`,
		body,
	);
}

async function post(
	settings: Settings,
	path: string,
	body: unknown,
): Promise<Response> {
	const url = new URL(path, settings.apiBaseUrl).toString();
	const res = await fetch(url, {
		method: "POST",
		headers: {
			"content-type": "application/json",
			...(await getAuthHeaders()),
		},
		body: JSON.stringify(body),
		signal: AbortSignal.timeout(API_TIMEOUT_MS),
	});
	if (!res.ok) throw new Error(`MoosPause API ${res.status} on ${path}`);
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
		question:
			"Nice, this fits your fitness goal. Is it within your budget, and will you stick with the habit?",
	},
	{
		words: ["book", "könyv", "course", "tanfolyam", "notebook", "füzet"],
		alignment: "aligned",
		goalWords: "your learning goal",
		question:
			"This fits your learning goal. Is it within your budget, and when will you start using it?",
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
		question:
			"Is this something you really want right now? If it is, go for it. If not, it can wait.",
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
	const id = `mock-${Math.random().toString(36).slice(2, 10)}`;
	if (!rule)
		return { id, alignment: "neutral", question: MOCK_NEUTRAL_QUESTION };
	return {
		id,
		alignment: rule.alignment,
		question: rule.question,
		...(rule.goalWords ? { goalWords: rule.goalWords } : {}),
	};
}
