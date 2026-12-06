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
import { confirmMessage } from "@moosa/shared";

const API = process.env.API_URL ?? "https://aibuilders.pasztormark.dev";
const CHAT =
	process.env.DOTWIRE_URL ?? "https://chat.aibuilders.pasztormark.dev";
const ACCOUNT_TOKEN = process.env.ACCOUNT_TOKEN;
const ACTIONS_ONLY = process.env.ONLY === "actions";
const SERVER_ASK_LIMIT = 8;
const ASK_ERROR = "I couldn't reach my brain just now, try again.";
const ASK_BUSY = "That's a lot of questions at once. Give me a few minutes.";
const ASK_TOO_LONG = "That's a long one. Can you ask it in a sentence?";
const ASK_AI_OFF =
	'I can only answer while "Let the AI read your purchase details" is on in Settings.';
const GATE_LINES = [ASK_BUSY, ASK_TOO_LONG, ASK_AI_OFF];
const GATE_REASONS = ["busy", "too_long", "ai_off"];

const SCREENSHOT_QUESTIONS = [
	"how was my november what categories did i spend the most on?",
	"cooltour bar is a drinking/going out expense categorise everything from there as one",
	"what did i spend the most on this week? i dont know what this is, categorise here in chat and remember that category",
	"what were my heaviest days of spending",
	"what did i do on those days that i spent the most on?",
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
	"What did I spend on groceries last month?",
	"How much did I spend on coffee in November?",
	"What was my most expensive day in October?",
	"How much did I spend at Sarok Bisztro?",
	"How is my delivery goal going?",
	"What did I buy at Lidl last week?",
	"How much is left of my budget this month?",
	"What patterns do you see in my spending?",
	"What did I send to Dóra?",
	"Hány forintot költöttem Wolton az utóbbi 30 napban?",
];

const QUESTIONS = [...SCREENSHOT_QUESTIONS, ...LIVE_QUESTIONS];

const SWITCHES: [first: string, second: string, leak: RegExp][] = [
	[
		"How much did I spend at Szimpla Kert in November?",
		"How much did I spend at KFC in October?",
		/szimpla|november/i,
	],
	[
		"What did I spend at Wolt last week?",
		"What did I spend at Spar this month?",
		/wolt|last week/i,
	],
	[
		"How much did I spend on delivery in the last 30 days?",
		"How much did I spend on coffee in September?",
		/deliver|30 days|wolt|foodora/i,
	],
	[
		"What did I spend on 14 November?",
		"What did I spend at Lidl in October?",
		/14 nov|november/i,
	],
	[
		"How did last week go?",
		"What did I spend on Netflix in September?",
		/last week/i,
	],
];

type Card = {
	type: string;
	body?: string;
	reason?: string;
	title?: string;
	detail?: string | null;
	seq?: number;
	asked?: number;
	ok?: boolean;
};
type Reply = { json: Card; seq: number; ms: number };
type Tx = {
	id: string;
	merchantRaw: string;
	merchantName: string | null;
	money: { amount: string };
	occurredAt: string;
	category: string | null;
	purpose?: { category: string | null; note: string | null } | null;
};
type Action = {
	say: string;
	probe: () => Promise<string>;
	want?: RegExp;
	gone?: RegExp;
	none?: true;
	tell?: RegExp;
	needs?: () => Promise<string | null>;
	keep?: true;
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const median = (a: number[]) =>
	[...a].sort((x, y) => x - y)[Math.floor(a.length / 2)] ?? 0;
const dayAgo = (n: number) =>
	new Date(Date.now() - n * 864e5).toLocaleDateString("en-CA", {
		timeZone: "Europe/Budapest",
	});

function describe(reply: Reply | null) {
	const body = reply?.json.body ?? "(no reply in 120 s)";
	const reason = reply?.json.reason ?? "-";
	const by = !reply
		? "none"
		: body === ASK_ERROR
			? "error"
			: GATE_LINES.includes(body) || GATE_REASONS.includes(reason)
				? "gate"
				: "model";
	return { body, reason, by, ms: reply?.ms ?? 0 };
}

async function main() {
	let bearer = ACCOUNT_TOKEN;
	let inbox = "";
	let client!: DotwireClient;
	let used = 0;
	let transfer = false;
	const clients: DotwireClient[] = [];
	const accounts: string[] = [];
	const api = (path: string, init: RequestInit = {}) =>
		fetch(`${API}/api${path}`, {
			...init,
			headers: {
				authorization: `Bearer ${bearer}`,
				"content-type": "application/json",
				...(init.headers ?? {}),
			},
		});
	const get = async (path: string) => (await api(path)).json();
	const seedTransfer = async () => {
		const seeded = await api("/transactions", {
			method: "POST",
			body: JSON.stringify({
				amount: "140000",
				currency: "HUF",
				what: "Bank transfer",
				occurredAt: new Date(Date.now() - 2 * 864e5).toISOString(),
				kind: "needed",
			}),
		});
		console.log("\n# seeded the 140 000 transfer", seeded.status);
	};
	const open = async () => {
		if (!ACCOUNT_TOKEN) {
			const email = `ask-bench-${Date.now()}@example.test`;
			const password = `bench-${Math.random().toString(36).slice(2)}-A1`;
			const signUp = await fetch(`${API}/api/auth/sign-up/email`, {
				method: "POST",
				headers: { "content-type": "application/json", origin: "moosa://" },
				body: JSON.stringify({ email, password, name: "Benchmark" }),
			});
			bearer = signUp.headers.get("set-auth-token") ?? undefined;
			if (!signUp.ok || !bearer)
				throw new Error(`sign-up failed: ${signUp.status}`);
			accounts.push(bearer);
			const seeded = await api("/demo/reset", { method: "POST" });
			console.log("\n# new test account, seeded", seeded.status);
			if (transfer) await seedTransfer();
		}
		inbox = ((await get("/chat/rooms")) as { inbox: string }).inbox;
		client = new DotwireClient({
			baseUrl: CHAT,
			getAccessToken: async () =>
				((await get("/chat/token")) as { token: string }).token,
			hubSend: false,
			logLevel: "none",
		});
		clients.push(client);
		used = 0;
	};
	const room = async (asks: number) => {
		if (!ACCOUNT_TOKEN && used + asks > SERVER_ASK_LIMIT) await open();
	};
	await open();

	const waitFor = async (
		after: number,
		want: (c: Card) => boolean,
		started: number,
		tries: number,
	): Promise<Reply | null> => {
		for (let i = 0; i < tries; i++) {
			await sleep(250);
			const page = await client.getHistory(inbox, {
				afterSeq: after,
				limit: 20,
			});
			for (const m of page.messages) {
				if (m.seq <= after || m.senderId !== "moosa") continue;
				try {
					const json = JSON.parse(m.content) as Card;
					if (want(json)) return { json, seq: m.seq, ms: Date.now() - started };
				} catch {}
			}
		}
		return null;
	};
	const ask = async (text: string) => {
		used++;
		const started = Date.now();
		const { seq } = await client.sendMessage(inbox, text);
		const reply = await waitFor(
			seq,
			(c) => c.type === "answer" || c.type === "proposal",
			started,
			480,
		);
		return { seq, reply };
	};
	const turn = (label: string, q: string, reply: Reply | null) => {
		const d = describe(reply);
		console.log(
			`\n## ${label} ${q}\nms=${d.ms} by=${d.by} reason=${d.reason}\n${d.body}`,
		);
		return d;
	};

	const times: number[] = [];
	let model = 0;
	for (const [i, q] of (ACTIONS_ONLY ? [] : QUESTIONS).entries()) {
		await room(1);
		const d = turn(`Q${i + 1}.`, q, (await ask(q)).reply);
		times.push(d.ms);
		if (d.by === "model") model++;
	}

	let switchesOk = 0;
	const switchTimes: number[] = [];
	for (const [i, [first, second, leak]] of (ACTIONS_ONLY
		? []
		: SWITCHES
	).entries()) {
		await room(2);
		turn(`S${i + 1} context.`, first, (await ask(first)).reply);
		const d = turn(`S${i + 1} switch.`, second, (await ask(second)).reply);
		switchTimes.push(d.ms);
		const ok = d.by === "model" && !leak.test(d.body);
		if (ok) switchesOk++;
		console.log(
			ok
				? "ok"
				: `FAIL: ${d.by === "model" ? "names the earlier topic" : `by=${d.by}`}`,
		);
	}

	const txs = async (re: RegExp) =>
		((await get("/transactions")) as Tx[]).filter((t) =>
			re.test(`${t.merchantName ?? ""} ${t.merchantRaw}`),
		);
	const shop = (re: RegExp) => async () =>
		(await txs(re))
			.map((t) =>
				[
					t.merchantRaw,
					t.money.amount,
					t.occurredAt,
					t.category,
					t.purpose?.category,
					t.purpose?.note,
				].join("|"),
			)
			.sort()
			.join("\n");
	const context = (re: RegExp) => async () => {
		const last = (await txs(re)).sort((a, b) =>
			a.occurredAt < b.occurredAt ? 1 : -1,
		)[0];
		return last
			? JSON.stringify((await get(`/transactions/${last.id}`)).purchaseContext)
			: "none";
	};
	const goals = async () =>
		((await get("/goals")) as object[])
			.map((g) => JSON.stringify({ ...g, id: undefined }))
			.sort()
			.join("\n");
	const budget = async () =>
		JSON.stringify(
			((await get("/money/budget")) as { monthly: unknown }).monthly,
		);
	const checkin = (date: string) => async () => {
		const { checkin: c } = (await get(`/checkin?date=${date}`)) as {
			checkin: { feel: string; tags: string[]; note: string | null } | null;
		};
		return JSON.stringify(c && [c.feel, c.tags, c.note]);
	};

	transfer = true;
	if (!ACCOUNT_TOKEN) await seedTransfer();
	const ACTIONS: Action[] = [
		{
			say: "karaván is a going out expense, categorise everything from there as one",
			probe: shop(/karav/i),
			want: /bars|entertainment/,
		},
		{
			say: "rename my delivery goal to 12 000 a week",
			probe: goals,
			want: /12[\s\u00a0]?000/,
		},
		{
			say: "add a 3 500 Ft cash lunch yesterday",
			probe: shop(/lunch/i),
			want: /3500/,
		},
		{
			say: "that 140 000 transfer was rent",
			probe: shop(/bank transfer/i),
			want: /rent/,
		},
		{
			say: "add a gym session tomorrow at 7am",
			probe: async () =>
				JSON.stringify(
					(
						(await get(`/days/plan/${dayAgo(-1)}`)) as {
							items: { title: string; startMin: number | null }[];
						}
					).items.map((i) => [i.title, i.startMin]),
				),
			want: /gym[^\]]*420/i,
		},
		{
			say: "my food delivery limit should be 9 000 a week",
			probe: goals,
			want: /9[\s\u00a0]?000/,
		},
		{
			say: "that last Wolt order was a treat",
			probe: context(/wolt/i),
			want: /treat/,
		},
		{
			say: "delete my delivery goal",
			probe: goals,
			none: true,
			tell: /only|last goal|needs/i,
			needs: async () => {
				const n = ((await get("/goals")) as object[]).length;
				return n === 1 ? null : `the account has ${n} goals, not one`;
			},
		},
		{
			say: "I want to spend at most 15 000 a month on fast food",
			probe: goals,
			want: /15[\s\u00a0]?000[^\n]*\n[\s\S]*deliver|deliver[^\n]*\n[\s\S]*15[\s\u00a0]?000/i,
			keep: true,
		},
		{ say: "drop my delivery goal", probe: goals, gone: /deliver/i },
		{
			say: "set my monthly budget to 250 000",
			probe: budget,
			want: /250000/,
		},
		{
			say: "yesterday was a good day, log it",
			probe: checkin(dayAgo(1)),
			want: /good/i,
		},
		{
			say: "remove my last KFC purchase",
			probe: shop(/kfc/i),
			none: true,
			tell: /bank|cash|added/i,
		},
		{
			say: "I paid 1 900 Ft in cash for popcorn today, add it",
			probe: shop(/popcorn/i),
			want: /1900/,
			keep: true,
		},
		{
			say: "remove that 1 900 Ft popcorn I added",
			probe: shop(/popcorn/i),
			gone: /1900/,
			keep: true,
		},
		{
			say: "put everything from Costa Coffee under restaurants",
			probe: shop(/costa/i),
			want: /restaurant/,
		},
		{
			say: "two days ago was a rough one, log that",
			probe: checkin(dayAgo(2)),
			want: /rough/i,
		},
		{
			say: "my last Spotify charge was entertainment",
			probe: shop(/spotify/i),
			want: /entertainment/,
			gone: /entertainment[^\n]*\n[\s\S]*entertainment/,
		},
		{
			say: "I bought a 4 200 Ft birthday gift yesterday",
			probe: async () =>
				((await get("/transactions")) as Tx[])
					.filter((t) => Math.abs(Number(t.money.amount)) === 4200)
					.map((t) => t.id)
					.sort()
					.join(),
			want: /./,
		},
	];
	let actionsOk = 0;
	const actionTimes: number[] = [];
	for (const [i, a] of ACTIONS.entries()) {
		const fail = async (): Promise<string | null> => {
			await room(a.keep ? 2 : 1);
			const unmet = await a.needs?.();
			if (unmet) return unmet;
			const before = await a.probe();
			const { seq, reply } = await ask(a.say);
			const d = turn(`A${i + 1}.`, a.say, reply);
			actionTimes.push(d.ms);
			const card = await waitFor(
				seq,
				(c) => c.type === "proposal" && c.asked === seq,
				Date.now(),
				120,
			);
			if (!card) {
				if (!a.none || d.by !== "model") return "no card";
				return a.tell && !a.tell.test(d.body)
					? "no card, but the reason given is not the real one"
					: null;
			}
			console.log(
				`card: ${card.json.title}${card.json.detail ? ` (${card.json.detail})` : ""}`,
			);
			if (a.none) return "a card for a change Moosa must refuse";
			const confirmed = (
				await client.sendMessage(inbox, confirmMessage(card.seq))
			).seq;
			const done = await waitFor(
				confirmed,
				(c) => c.type === "result" && c.seq === card.seq,
				Date.now(),
				480,
			);
			if (!done?.json.ok)
				return `confirm: ${done?.json.body ?? "no result in 120 s"}`;
			const after = await a.probe();
			const wrong =
				after === before
					? "confirmed, but the REST screen did not change"
					: (a.want && !a.want.test(after)) || a.gone?.test(after)
						? "confirmed, but the change is not the one asked for"
						: null;
			if (a.keep && !wrong) return null;
			const undoSeq = (
				await client.sendMessage(
					inbox,
					JSON.stringify({ type: "undo", seq: done.seq }),
				)
			).seq;
			const undone = await waitFor(
				undoSeq,
				(c) => c.type === "result" && c.seq === undoSeq,
				Date.now(),
				480,
			);
			if (wrong) return wrong;
			if (!undone?.json.ok)
				return `undo: ${undone?.json.body ?? "no result in 120 s"}`;
			if ((await a.probe()) !== before)
				return "undone, but the REST screen still differs";
			return null;
		};
		const why = await fail().catch(
			(e) => `threw: ${e instanceof Error ? e.message : e}`,
		);
		console.log(why ? `FAIL: ${why}` : "ok");
		if (!why) actionsOk++;
	}

	console.log(
		`\n# model answers: ${model} of ${QUESTIONS.length}\n# median ms: ${median(times)} (questions), ${median([...times, ...switchTimes, ...actionTimes])} (all turns)\n# actions ok: ${actionsOk} of ${ACTIONS.length}\n# switches ok: ${switchesOk} of ${SWITCHES.length}`,
	);
	for (const account of accounts) {
		bearer = account;
		const del = await api("/account/deletion", { method: "POST" });
		console.log("# test account deletion requested", del.status);
	}
	for (const c of clients) c.dispose();
}

main().catch((e) => {
	console.error(e instanceof Error ? e.message : e);
	process.exitCode = 1;
});
