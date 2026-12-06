/**
 * #224: asks the Ask Moosa benchmark questions on a running server, the way
 * the app does (a fresh test account, the demo persona, the chat service),
 * and prints each answer with its reason. Deletes the test account at the end
 * (Moosa's 7-day deletion).
 *
 *   pnpm --filter @moosa/api exec tsx ../mobile/scripts/ask-live.ts > ask-live.txt
 *
 * API_URL and DOTWIRE_URL default to the deployed server.
 */
import { DotwireClient } from "@dotwire/client";

const API = process.env.API_URL ?? "https://aibuilders.pasztormark.dev";
const CHAT =
	process.env.DOTWIRE_URL ?? "https://chat.aibuilders.pasztormark.dev";
const FALLBACKS = [
	"I couldn't put that answer together just now",
	"I can't answer that right now",
	"I can only talk about your own spending",
	"I don't give advice",
	"I can't see that in your data",
];

/**
 * The benchmark questions, fitted to the demo persona's shops (42 days of
 * data); the chips are added as they come.
 */
const LIVE_QUESTIONS = [
	"How was my November? What was my biggest expense category, and what were my worst purchases, like impulse buying-wise?",
	"What was my biggest expense category last month?",
	"What were my biggest purchases in November?",
	"Which November purchases were impulse buys?",
	"How much did I spend on delivery in November?",
	"Was November more than usual?",
	"How does November compare to October?",
	"How did last week go?",
	"How is this week going compared to last week?",
	"Why was Tuesday so expensive?",
	"Why did I spend so much on 14 November?",
	"How much did I spend at Szimpla Kert?",
	"How much did I spend at KFC in the last 3 months?",
	"Which shops did I spend the most at this month?",
	"How much did I spend at Foodora in the last 3 months?",
	"What did I spend in September?",
	"Am I spending more at Foodora than usual?",
	"What did I spend most on this month?",
	"Where did my money go in the last 30 days?",
	"What did I spend on fast food in November, and where?",
	"Mennyit költöttem novemberben?",
	"Mire költöttem a legtöbbet a múlt héten?",
	"How much did I spend yesterday?",
	"Which weekday do I spend the most on?",
	"How much did I spend on delivery in October?",
];

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main() {
	const email = `ask-bench-${Date.now()}@example.test`;
	const password = `bench-${Math.random().toString(36).slice(2)}-A1`;
	const signUp = await fetch(`${API}/api/auth/sign-up/email`, {
		method: "POST",
		headers: { "content-type": "application/json", origin: "moosa://" },
		body: JSON.stringify({ email, password, name: "Benchmark" }),
	});
	const bearer = signUp.headers.get("set-auth-token");
	if (!signUp.ok || !bearer)
		throw new Error(`sign-up failed: ${signUp.status}`);
	const api = (path: string, init: RequestInit = {}) =>
		fetch(`${API}/api${path}`, {
			...init,
			headers: {
				authorization: `Bearer ${bearer}`,
				"content-type": "application/json",
				...(init.headers ?? {}),
			},
		});
	const seeded = await api("/demo/reset", { method: "POST" });
	console.log("# seeded", seeded.status);
	const { inbox } = (await (await api("/chat/rooms")).json()) as {
		inbox: string;
	};
	const token = async () =>
		((await (await api("/chat/token")).json()) as { token: string }).token;
	const client = new DotwireClient({
		baseUrl: CHAT,
		getAccessToken: token,
		hubSend: false,
		logLevel: "none",
	});
	const suggestions = (await (await api("/moosa/suggestions")).json()) as {
		suggestions: string[];
	};
	console.log("# empty-chat suggestions", JSON.stringify(suggestions));
	const asked = new Set<string>();
	const queue = [...LIVE_QUESTIONS, ...suggestions.suggestions];
	let ok = 0;
	let byModel = 0;
	let n = 0;
	while (queue.length > 0) {
		const q = queue.shift() as string;
		if (asked.has(q)) continue;
		asked.add(q);
		n++;
		const { seq } = await client.sendMessage(inbox, q);
		let reply: {
			body: string;
			reason?: string;
			suggestions?: string[];
		} | null = null;
		// Only Moosa's answer or card counts, not a habit notice or a nudge.
		for (let i = 0; i < 120 && !reply; i++) {
			await sleep(1000);
			const page = await client.getHistory(inbox, { afterSeq: seq, limit: 10 });
			for (const m of page.messages) {
				if (m.seq <= seq || m.senderId !== "moosa") continue;
				try {
					const json = JSON.parse(m.content);
					if (json.type === "answer" || json.type === "proposal") {
						reply = json;
						break;
					}
				} catch {}
			}
		}
		const body = reply?.body ?? "(no reply in 120 s)";
		// The answer written in code (when the model failed) has a fixed shape.
		const fromCode =
			/bills left out\.|számlák nélkül\)|^For .* I have nothing|^(Yesterday|Today|\w{3} \d{1,2} \w{3}|[A-Z][a-z]+day) you spent .* on \d+ purchases?\./.test(
				body,
			);
		const good =
			reply !== null &&
			reply.reason === "answered" &&
			!FALLBACKS.some((f) => body.startsWith(f));
		if (good) ok++;
		if (good && !fromCode) byModel++;
		console.log(
			`\n## ${n}. ${q}\n${good ? (fromCode ? "OK-CODE" : "OK-AI") : "CHECK"} [${reply?.reason ?? "-"}] ${body}`,
		);
		if (reply?.suggestions?.length)
			console.log(`chips: ${reply.suggestions.join(" | ")}`);
		for (const s of reply?.suggestions ?? [])
			if (!asked.has(s) && n + queue.length < 45) queue.push(s);
		// Stay under Ask Moosa's limit of 8 questions in 10 minutes.
		if (n % 8 === 0) await sleep(10 * 60_000 + 5_000);
	}
	console.log(
		`\n# ${ok} of ${n} answered from data, ${byModel} written by the AI`,
	);
	const del = await api("/account/deletion", { method: "POST" });
	console.log("# test account deletion requested", del.status);
	client.dispose();
}

main().catch((e) => {
	console.error(e instanceof Error ? e.message : e);
	process.exitCode = 1;
});
