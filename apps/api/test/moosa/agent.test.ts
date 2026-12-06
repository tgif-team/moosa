import assert from "node:assert/strict";
import { test } from "node:test";
import type { MoosaCard } from "@moosa/shared";
import { z } from "zod";
import type { ChatMessage, chatWithTools } from "../../src/lib/llm";
import {
	AGENT_BUDGET_MS,
	AGENT_RULES,
	ASK_MODEL,
	CONTEXT_LEAD,
	claimsChange,
	REPEATED,
	runAgent,
} from "../../src/lib/moosa/agent";
import type { AnyTool, ToolCtx } from "../../src/lib/moosa/tools/types";
import { TONE_RULES } from "../../src/lib/tone";

type Opts = Parameters<typeof chatWithTools>[0];
type Round = Awaited<ReturnType<typeof chatWithTools>>;

const ctx = {
	userId: "u1",
	question: "How was November?",
	history: [
		{ from: "user", text: "hi" },
		{ from: "moosa", text: "Hello!" },
	],
	pack: { today: { date: "2026-12-06" } },
} as unknown as ToolCtx;

let n = 0;
const call = (name: string, args: unknown = {}) => ({
	id: `call${++n}`,
	name,
	arguments: JSON.stringify(args),
});
const round = (...toolCalls: Round["toolCalls"]): Round => ({
	content: "",
	toolCalls,
});
const reply = (body: string, suggestions: string[] = []) =>
	round(call("reply", { body, suggestions }));
const read = () =>
	round(call("spending", { from: "2026-11-01", to: "2026-11-30" }));

function script(rounds: (Round | Promise<Round>)[]) {
	const calls: Opts[] = [];
	const chat = async (opts: Opts) => {
		calls.push({ ...opts, messages: structuredClone(opts.messages) });
		const next = rounds.shift();
		if (!next) throw new Error("unexpected chat call");
		return next;
	};
	return { calls, chat: chat as typeof chatWithTools };
}

const toolMessages = (opts: Opts | undefined) =>
	(opts?.messages ?? []).filter(
		(m): m is Extract<ChatMessage, { role: "tool" }> => m.role === "tool",
	);
const lastUser = (opts: Opts | undefined) =>
	(opts?.messages ?? []).filter((m) => m.role === "user").at(-1)?.content;

const spending: AnyTool = {
	kind: "read",
	name: "spending",
	description: "Spending over a period",
	args: z.object({ from: z.string(), to: z.string() }),
	run: async () => ({
		total: "61200",
		categories: [
			{ name: "Groceries", spent: "61 200 Ft" },
			{ name: "Eating out", spent: "12 400 Ft" },
		],
	}),
};

const card: MoosaCard = {
	body: "Mark it as groceries?",
	title: "Groceries",
	detail: null,
	confirm: "Yes",
	action: {
		type: "payment_set",
		side: "out",
		id: "00000000-0000-4000-8000-000000000001",
		category: "groceries",
	},
};

const categorise: AnyTool = {
	kind: "write",
	name: "categorise",
	description: "Categorise a purchase",
	args: z.object({ purchase: z.string(), category: z.string() }),
	card: async () => ({ card }),
};

const run = (chat: typeof chatWithTools, tools: AnyTool[] = [spending]) =>
	runAgent({ ctx, tools, context: { language: "en" } }, { chat });

test("reads then replies", async () => {
	const { calls, chat } = script([
		read(),
		reply("You spent 61200 in November.", ["And October?"]),
	]);
	const out = await run(chat);
	assert.deepEqual(out, {
		by: "model",
		body: "You spent 61200 in November.",
		suggestions: ["And October?"],
		cards: [],
		steps: 2,
		tools: ["spending"],
	});
	const first = calls[0] as Opts;
	assert.equal(first.model, ASK_MODEL);
	assert.equal(first.toolChoice, "any");
	assert.deepEqual(
		first.tools.map((t) => t.function.name),
		["spending", "reply"],
	);
	assert.deepEqual(first.messages, [
		{
			role: "system",
			content: `${TONE_RULES}\n\n${AGENT_RULES}\n\n${CONTEXT_LEAD}\n{"language":"en"}`,
		},
		{ role: "user", content: "hi" },
		{ role: "assistant", content: "Hello!" },
		{ role: "user", content: "How was November?" },
	]);
	assert.match(toolMessages(calls[1])[0]?.content ?? "", /"total":"61200"/);
});

test("invented number is retried then error", async () => {
	const twice = script([
		read(),
		reply("You spent 999."),
		reply("You spent 999."),
	]);
	const out = await run(twice.chat);
	assert.equal(out.by, "error");
	assert.match(out.by === "error" ? out.why : "", /999/);
	assert.equal(
		lastUser(twice.calls[2]),
		"Your reply was refused: number not in the facts: 999. Use only numbers written in the tool results or the user's message, exactly as written. If the tools found nothing, say you can't find it, with no numbers.",
	);

	const fixed = script([
		read(),
		reply("You spent 999."),
		reply("You spent 61200."),
	]);
	const again = await run(fixed.chat);
	assert.equal(again.by, "model");
	assert.equal(again.steps, 3);
});

test("write tool cards are collected once", async () => {
	const { calls, chat } = script([
		round(
			call("categorise", { purchase: "p1", category: "groceries" }),
			call("categorise", { purchase: "p1", category: "groceries" }),
		),
		reply("Here is the card."),
	]);
	const out = await run(chat, [spending, categorise]);
	assert.equal(out.by, "model");
	assert.deepEqual(out.by === "model" ? out.cards : null, [card]);
	assert.deepEqual(
		toolMessages(calls[1]).map((m) => JSON.parse(m.content)),
		[{ shown: "Groceries" }, { shown: "Groceries", repeated: REPEATED }],
	);
});

test("a repeated identical read is answered without running the tool again", async () => {
	let runs = 0;
	const counted: AnyTool = {
		...spending,
		run: async () => ({ total: "61200", runs: ++runs }),
	};
	const { calls, chat } = script([
		read(),
		read(),
		reply("You spent 61200 in November."),
	]);
	const out = await run(chat, [counted]);
	assert.equal(out.by, "model");
	assert.equal(runs, 1);
	assert.deepEqual(JSON.parse(toolMessages(calls[2])[1]?.content ?? ""), {
		repeated: REPEATED,
	});
});

test("a later round's card from the same tool replaces the earlier one", async () => {
	const filed: AnyTool = {
		...categorise,
		card: async (a: { category: string }) => ({
			card: {
				...card,
				title: a.category,
				action: { ...card.action, category: a.category },
			} as MoosaCard,
		}),
	};
	const titles = async (rounds: Round[]) => {
		const out = await run(script(rounds).chat, [spending, filed]);
		return out.by === "model" ? out.cards.map((c) => c.title) : null;
	};
	const first = call("categorise", { purchase: "p1", category: "coffee" });
	const second = call("categorise", { purchase: "p2", category: "bars" });
	assert.deepEqual(
		await titles([round(first), round(second), reply("Here is the card.")]),
		["bars"],
	);
	assert.deepEqual(
		await titles([round(first, second), reply("Here are the cards.")]),
		["coffee", "bars"],
	);
});

test("picker ends the turn", async () => {
	const picker = "Which one: 5 000 Ft on 3 Dec or 5 000 Ft on 4 Dec?";
	const split: AnyTool = {
		kind: "write",
		name: "split",
		description: "Split a purchase",
		args: z.object({ purchase: z.string() }),
		card: async () => ({ picker }),
	};
	const { calls, chat } = script([
		round(call("split", { purchase: "p1" })),
		reply("never"),
	]);
	const out = await run(chat, [split]);
	assert.deepEqual(out, {
		by: "code",
		body: picker,
		cards: [],
		steps: 1,
		tools: ["split"],
	});
	assert.equal(calls.length, 1);
	assert.ok(!JSON.stringify(calls).includes("5 000"));
});

test("round five forces reply", async () => {
	const { calls, chat } = script([
		read(),
		read(),
		read(),
		read(),
		reply("Spent: 61200."),
	]);
	const out = await run(chat);
	assert.equal(out.by, "model");
	assert.equal(out.steps, 5);
	assert.deepEqual(
		calls.map((c) => c.toolChoice),
		[
			"any",
			"any",
			"any",
			"any",
			{ type: "function", function: { name: "reply" } },
		],
	);
});

test("hungarian answer passes guard and banned word refuses", async () => {
	const good = script([
		read(),
		reply("Novemberben **61 200 Ft**-ot költöttél élelmiszerre."),
	]);
	const ok = await run(good.chat);
	assert.equal(ok.by, "model");

	const bad = script([
		read(),
		reply("Ne legyen bűntudatod a 61 200 Ft miatt."),
		reply("Ne legyen bűntudatod."),
	]);
	const refused = await run(bad.chat);
	assert.deepEqual(
		refused.by === "error" ? refused.why : null,
		"banned word: bűntudat",
	);
	assert.match(lastUser(bad.calls[2]) ?? "", /banned word: bűntudat/);
});

test("list markers are not numbers", async () => {
	const body = "1. Groceries 61 200 Ft\n2) Eating out 12 400 Ft";
	const { chat } = script([read(), reply(body)]);
	const out = await run(chat);
	assert.equal(out.by, "model");
	assert.equal(out.by === "model" ? out.body : null, body);
});

test("plain content without reply is the answer", async () => {
	const { chat } = script([
		read(),
		{ content: "You spent 61200.", toolCalls: [] },
	]);
	assert.deepEqual(await run(chat), {
		by: "model",
		body: "You spent 61200.",
		suggestions: [],
		cards: [],
		steps: 2,
		tools: ["spending"],
	});

	const guarded = script([
		read(),
		{ content: "You spent 777.", toolCalls: [] },
		reply("You spent 61200."),
	]);
	const out = await run(guarded.chat);
	assert.equal(out.by, "model");
	assert.match(
		lastUser(guarded.calls[2]) ?? "",
		/number not in the facts: 777/,
	);
});

test("tool error goes back to the model", async () => {
	const broken: AnyTool = {
		...spending,
		run: async () => {
			throw new Error("database down");
		},
	};
	const { calls, chat } = script([
		round(
			call("spending", { from: "2026-11-01", to: "2026-11-30" }),
			call("spending", { from: 5 }),
		),
		reply("I couldn't read your spending just now."),
	]);
	const out = await run(chat, [broken]);
	assert.equal(out.by, "model");
	const [thrown, invalid] = toolMessages(calls[1]).map((m) =>
		JSON.parse(m.content),
	);
	assert.deepEqual(thrown, { error: "could not read" });
	assert.match(invalid.error, /^invalid arguments: /);
});

test("long tool output is cut", async () => {
	const big: AnyTool = {
		...spending,
		run: async () => ({ rows: "x".repeat(5000) }),
	};
	const { calls, chat } = script([read(), reply("Done.")]);
	await run(chat, [big]);
	const sent = JSON.parse(toolMessages(calls[1])[0]?.content ?? "{}");
	assert.equal(sent.cut, true);
	assert.equal(sent.part.length, 4000);
});

test("timeout is an error", async () => {
	let t = 0;
	const slow: AnyTool = {
		...spending,
		run: async () => {
			t = AGENT_BUDGET_MS + 1;
			return { total: "61200" };
		},
	};
	const { calls, chat } = script([read(), new Promise<Round>(() => {})]);
	const out = await runAgent(
		{ ctx, tools: [slow], context: {} },
		{ chat, now: () => t },
	);
	assert.equal(out.by, "error");
	assert.equal(calls.length, 1);
});

test("a tool schema that cannot be sent is an error, not a throw", async () => {
	const dated: AnyTool = { ...spending, args: z.date() };
	const { calls, chat } = script([reply("never")]);
	const out = await run(chat, [dated]);
	assert.equal(out.by, "error");
	assert.equal(calls.length, 0);
});

test("a guard refusal on the forced round gets one more forced round", async () => {
	const { calls, chat } = script([
		read(),
		read(),
		read(),
		read(),
		reply("You spent 999."),
		reply("You spent 61200."),
	]);
	const out = await run(chat);
	assert.equal(out.by, "model");
	assert.equal(out.steps, 6);
	assert.deepEqual(calls[5]?.toolChoice, {
		type: "function",
		function: { name: "reply" },
	});
});

test("a second refusal on the forced rounds returns the guard reason", async () => {
	const { calls, chat } = script([
		read(),
		read(),
		read(),
		read(),
		reply("You spent 999."),
		reply("You spent 888."),
	]);
	const out = await run(chat);
	assert.equal(out.by, "error");
	assert.match(out.by === "error" ? out.why : "", /888/);
	assert.equal(calls.length, 6);
});

test("the rules say a shown card waits for the tap", () => {
	assert.match(AGENT_RULES, /already shown waits for the user's tap/);
});

test("open_deck puts open questions on the answer", async () => {
	const openDeck: AnyTool = {
		kind: "write",
		name: "open_deck",
		description: "Open the deck",
		args: z.object({}),
		card: async () => ({ open: "questions" }),
	};
	const { chat } = script([
		round(call("open_deck")),
		reply("Tap below to sort them."),
	]);
	const out = await run(chat, [openDeck]);
	assert.equal(out.by, "model");
	assert.equal(out.by === "model" ? out.open : null, "questions");
	assert.equal(out.by === "model" ? out.cards.length : -1, 0);
});

test("an answer without open_deck carries no open", async () => {
	const { chat } = script([reply("Hello.")]);
	const out = await run(chat);
	assert.ok(out.by === "model" && !("open" in out));
});

test("a reply that says a change is done is a claim", () => {
	for (const body of [
		"Everything at Szimpla Kert is now categorised as **bars**.",
		"Added: **cash lunch · 3 500 Ft · yesterday**.",
		"I'll now categorise all Szimpla Kert purchases.",
		"Friday logged as rough.",
		"Beállítottam a havi kereted.",
		"Átneveztem a célod.",
	])
		assert.equal(claimsChange(body), true, body);
	for (const body of [
		"Tap the card to file Szimpla Kert under bars.",
		"You spent **12 000 Ft** at Wolt this week.",
		"I can't find Sarok Bisztro in your purchases.",
		"Your budget is set at 200 000 Ft a month.",
	])
		assert.equal(claimsChange(body), false, body);
});

test("a reply that points at a card it never made is retried", async () => {
	const { calls, chat } = script([
		read(),
		reply("Tap the card to file it as rent."),
		reply("You spent 61200."),
	]);
	const out = await run(chat);
	assert.equal(out.by, "model");
	assert.match(lastUser(calls[2]) ?? "", /you made no card in this turn/);
});

test("a reply next to a read waits for the read's result", async () => {
	const { calls, chat } = script([
		round(
			call("spending", { from: "2026-11-01", to: "2026-11-30" }),
			call("reply", { body: "You spent a lot.", suggestions: [] }),
		),
		reply("You spent 61200."),
	]);
	const out = await run(chat);
	assert.equal(out.by, "model");
	assert.equal(out.by === "model" ? out.body : null, "You spent 61200.");
	assert.equal(out.steps, 2);
	const [read, refused] = toolMessages(calls[1]).map((m) =>
		JSON.parse(m.content),
	);
	assert.equal(read.total, "61200");
	assert.match(refused.refused, /read the results/);
});

test("a reply next to a write that asks back waits for the ask", async () => {
	const asking: AnyTool = {
		...categorise,
		card: async () => ({ ask: "Tell me which payment, and what it was." }),
	};
	const { calls, chat } = script([
		round(
			call("categorise", { purchase: "p1", category: "groceries" }),
			call("reply", { body: "Here is the card.", suggestions: [] }),
		),
		reply("Which payment do you mean?"),
	]);
	const out = await run(chat, [asking]);
	assert.equal(out.by, "model");
	assert.equal(
		out.by === "model" ? out.body : null,
		"Which payment do you mean?",
	);
	assert.equal(calls.length, 2);
	assert.deepEqual(JSON.parse(toolMessages(calls[1])[0]?.content ?? ""), {
		ask: "Tell me which payment, and what it was.",
	});
});

test("a reply next to cards only is accepted in the same round", async () => {
	const { calls, chat } = script([
		round(
			call("categorise", { purchase: "p1", category: "groceries" }),
			call("reply", { body: "Tap the card to save it.", suggestions: [] }),
		),
	]);
	const out = await run(chat, [categorise]);
	assert.equal(out.by, "model");
	assert.deepEqual(out.by === "model" ? out.cards : null, [card]);
	assert.equal(calls.length, 1);
});

test("the user's own numbers pass the guard", async () => {
	const budget: AnyTool = {
		...categorise,
		name: "budget",
		args: z.object({ amount: z.string() }),
	};
	for (const question of [
		"set my budget to 250 000",
		"set my budget to 250k",
	]) {
		const { chat } = script([
			round(call("budget", { amount: "250000" })),
			reply("Here's a card for a 250 000 Ft budget."),
		]);
		const out = await runAgent(
			{ ctx: { ...ctx, question }, tools: [budget], context: {} },
			{ chat },
		);
		assert.equal(out.by, "model", JSON.stringify(out));
	}
});

test("cards made before an error or a picker are kept", async () => {
	const failing = script([
		round(call("categorise", { purchase: "p1", category: "groceries" })),
		reply("That is 999."),
		reply("That is 888."),
	]);
	const failed = await run(failing.chat, [categorise]);
	assert.equal(failed.by, "error");
	assert.deepEqual(failed.cards, [card]);

	const picker: AnyTool = {
		...categorise,
		name: "money_in_set",
		card: async () => ({ picker: "Which one: a or b?" }),
	};
	const picking = script([
		round(
			call("categorise", { purchase: "p1", category: "groceries" }),
			call("money_in_set", { purchase: "x", category: "salary" }),
		),
	]);
	const picked = await run(picking.chat, [categorise, picker]);
	assert.equal(picked.by, "code");
	assert.deepEqual(picked.cards, [card]);
});
