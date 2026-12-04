import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import { goalDraftsSchema } from "@moosa/shared";
import { z } from "zod";
import { generateStructured } from "../src/lib/llm";
import { TONE_RULES } from "../src/lib/tone";

const realFetch = globalThis.fetch;

type Call = { url: string; init: RequestInit };

let calls: Call[];
let queue: Response[];

const ok = (content: string) =>
	new Response(JSON.stringify({ choices: [{ message: { content } }] }), {
		status: 200,
	});

const answerSchema = z.object({ answer: z.string() });
const fallback = { answer: "fallback" };

beforeEach(() => {
	process.env.MISTRAL_API_KEY = "test-key";
	calls = [];
	queue = [];
	globalThis.fetch = (async (
		url: string | URL | Request,
		init?: RequestInit,
	) => {
		calls.push({ url: String(url), init: init ?? {} });
		const next = queue.shift();
		if (!next) throw new Error("unexpected fetch");
		return next;
	}) as typeof fetch;
	mock.method(console, "warn", () => {});
});

afterEach(() => {
	globalThis.fetch = realFetch;
	mock.restoreAll();
});

describe("generateStructured", () => {
	it("no key returns fallback without fetch", async () => {
		delete process.env.MISTRAL_API_KEY;
		const result = await generateStructured({
			task: "Say hi",
			input: { a: 1 },
			schema: answerSchema,
			fallback,
		});
		assert.deepEqual(result, fallback);
		assert.equal(calls.length, 0);
		const warn = console.warn as unknown as ReturnType<typeof mock.fn>;
		assert.deepEqual(warn.mock.calls[0].arguments, [
			"[llm] fallback:",
			"no MISTRAL_API_KEY",
		]);
	});

	it("empty key counts as no key", async () => {
		process.env.MISTRAL_API_KEY = "";
		const result = await generateStructured({
			task: "Say hi",
			input: { a: 1 },
			schema: answerSchema,
			fallback,
		});
		assert.deepEqual(result, fallback);
		assert.equal(calls.length, 0);
		const warn = console.warn as unknown as ReturnType<typeof mock.fn>;
		assert.deepEqual(warn.mock.calls[0].arguments, [
			"[llm] fallback:",
			"no MISTRAL_API_KEY",
		]);
	});

	it("valid reply returns parsed data", async () => {
		queue.push(ok('{"answer":"hi"}'));
		const result = await generateStructured({
			task: "Say hi",
			input: { a: 1 },
			schema: answerSchema,
			fallback,
		});
		assert.deepEqual(result, { answer: "hi" });
		assert.equal(calls.length, 1);

		const { url, init } = calls[0];
		assert.equal(url, "https://api.mistral.ai/v1/chat/completions");
		assert.equal(init.method, "POST");
		const headers = new Headers(init.headers);
		assert.equal(headers.get("Authorization"), "Bearer test-key");
		assert.equal(headers.get("Content-Type"), "application/json");
		assert.ok(init.signal instanceof AbortSignal);

		const body = JSON.parse(String(init.body));
		assert.equal(body.model, "mistral-small-latest");
		assert.equal(body.temperature, 0);
		assert.equal(body.response_format.type, "json_schema");
		assert.equal(body.response_format.json_schema.strict, true);
		assert.equal(body.response_format.json_schema.name, "output");
		assert.deepEqual(
			body.response_format.json_schema.schema,
			z.toJSONSchema(answerSchema),
		);
		assert.deepEqual(body.messages[0], {
			role: "system",
			content: `${TONE_RULES}\n\nSay hi`,
		});
		assert.deepEqual(body.messages[1], { role: "user", content: '{"a":1}' });

		const warn = console.warn as unknown as ReturnType<typeof mock.fn>;
		assert.equal(warn.mock.calls.length, 0);
	});

	it("goalDraftsSchema reply validates", async () => {
		const drafts = {
			goals: [
				{
					type: "limit",
					originalWords: "spend less on delivery",
					subject: "delivery",
					cap: { amount: "5000", currency: "HUF" },
					period: "week",
				},
			],
		};
		queue.push(ok(JSON.stringify(drafts)));
		const result = await generateStructured({
			task: "Turn the goal text into drafts",
			input: { text: "spend less on delivery" },
			schema: goalDraftsSchema,
			fallback: { goals: [] } as never,
		});
		assert.deepEqual(result, drafts);
	});
});

describe("TONE_RULES", () => {
	it("carries the fixed rules", () => {
		assert.match(TONE_RULES, /Never shame/);
		assert.match(TONE_RULES, /"healthy" or "unhealthy"/);
		assert.match(TONE_RULES, /The user decides/);
		assert.match(TONE_RULES, /Do not invent facts/);
	});
});
