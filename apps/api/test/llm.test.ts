import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import { goalDraftsSchema } from "@moosa/shared";
import { z } from "zod";
import { generateStructured } from "../src/lib/llm";
import { TONE_RULES } from "../src/lib/tone";

const realFetch = globalThis.fetch;

type Call = { url: string; init: RequestInit };

let calls: Call[];
let queue: (Response | Error)[];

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
		if (next instanceof Response) return next;
		throw next;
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

	it("sends the model it is given, and the small one by default", async () => {
		queue.push(ok('{"answer":"a"}'), ok('{"answer":"b"}'));
		await generateStructured({
			task: "t",
			input: {},
			schema: answerSchema,
			fallback,
			model: "mistral-medium-latest",
		});
		await generateStructured({
			task: "t",
			input: {},
			schema: answerSchema,
			fallback,
		});
		const model = (i: number) => JSON.parse(calls[i].init.body as string).model;
		assert.equal(model(0), "mistral-medium-latest");
		assert.equal(model(1), "mistral-small-latest");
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

const timeoutError = () =>
	new DOMException("The operation was aborted due to timeout", "TimeoutError");

const request = () =>
	generateStructured({
		task: "Say hi",
		input: { a: 1 },
		schema: answerSchema,
		fallback,
	});

const warnCalls = () =>
	(console.warn as unknown as ReturnType<typeof mock.fn>).mock.calls;

describe("generateStructured retry and fallback", () => {
	it("invalid then valid retries with error note", async () => {
		queue.push(ok('{"answer":5}'), ok('{"answer":"ok"}'));
		const result = await request();
		assert.deepEqual(result, { answer: "ok" });
		assert.equal(calls.length, 2);

		const second = JSON.parse(String(calls[1].init.body));
		assert.equal(second.messages.length, 4);
		assert.deepEqual(second.messages[2], {
			role: "assistant",
			content: '{"answer":5}',
		});
		assert.equal(second.messages[3].role, "user");
		assert.ok(
			second.messages[3].content.startsWith("That reply was invalid: "),
		);
		assert.equal(calls[0].init.signal, calls[1].init.signal);
	});

	it("invalid twice returns fallback", async () => {
		queue.push(ok('{"answer":5}'), ok('{"answer":6}'));
		const result = await request();
		assert.deepEqual(result, fallback);
		assert.equal(calls.length, 2);
		assert.deepEqual(warnCalls()[0].arguments, [
			"[llm] fallback:",
			"invalid output",
		]);
	});

	it("non-JSON content counts as invalid", async () => {
		queue.push(ok("not json"), ok('{"answer":"ok"}'));
		const result = await request();
		assert.deepEqual(result, { answer: "ok" });
		assert.equal(calls.length, 2);
		const second = JSON.parse(String(calls[1].init.body));
		assert.ok(second.messages[3].content.includes("not valid JSON"));
	});

	it("missing choices counts as invalid", async () => {
		queue.push(
			new Response("{}", { status: 200 }),
			new Response("{}", { status: 200 }),
		);
		const result = await request();
		assert.deepEqual(result, fallback);
		assert.equal(calls.length, 2);
		const second = JSON.parse(String(calls[1].init.body));
		assert.equal(second.messages.length, 3);
		assert.equal(second.messages[2].role, "user");
		assert.ok(
			second.messages[2].content.startsWith("That reply was invalid: "),
		);
		assert.ok(second.messages[2].content.includes("no content"));
	});

	it("500 then valid retries", async () => {
		queue.push(new Response("boom", { status: 500 }), ok('{"answer":"ok"}'));
		const result = await request();
		assert.deepEqual(result, { answer: "ok" });
		assert.equal(calls.length, 2);
		assert.equal(JSON.parse(String(calls[1].init.body)).messages.length, 2);
	});

	it("network error then valid retries", async () => {
		queue.push(new TypeError("fetch failed"), ok('{"answer":"ok"}'));
		const result = await request();
		assert.deepEqual(result, { answer: "ok" });
		assert.equal(calls.length, 2);
	});

	for (const status of [400, 401, 402, 429]) {
		it(`${status} falls back without retry`, async () => {
			queue.push(new Response(`${"x".repeat(500)}test-key`, { status }));
			const result = await request();
			assert.deepEqual(result, fallback);
			assert.equal(calls.length, 1);
			const reason = String(warnCalls()[0].arguments[1]);
			assert.ok(reason.startsWith(`http ${status} `));
			assert.ok(reason.length <= 5 + 3 + 1 + 200);
			assert.ok(!reason.includes("test-key"));
		});
	}

	it("timeout falls back without retry", async () => {
		queue.push(timeoutError());
		const result = await request();
		assert.deepEqual(result, fallback);
		assert.equal(calls.length, 1);
		assert.deepEqual(warnCalls()[0].arguments, ["[llm] fallback:", "timeout"]);
	});

	it("timeout during retry falls back", async () => {
		queue.push(ok('{"answer":5}'), timeoutError());
		const result = await request();
		assert.deepEqual(result, fallback);
		assert.equal(calls.length, 2);
		assert.deepEqual(warnCalls()[0].arguments, ["[llm] fallback:", "timeout"]);
	});

	it("unserializable input resolves to fallback without fetch", async () => {
		const result = await generateStructured({
			task: "Say hi",
			input: { n: 1n },
			schema: answerSchema,
			fallback,
		});
		assert.deepEqual(result, fallback);
		assert.equal(calls.length, 0);
		assert.equal(warnCalls().length, 1);
		assert.ok(String(warnCalls()[0].arguments[1]).startsWith("error "));
	});

	it("circular input resolves to fallback without fetch", async () => {
		const input: Record<string, unknown> = {};
		input.self = input;
		const result = await generateStructured({
			task: "Say hi",
			input,
			schema: answerSchema,
			fallback,
		});
		assert.deepEqual(result, fallback);
		assert.equal(calls.length, 0);
		assert.equal(warnCalls().length, 1);
		assert.ok(String(warnCalls()[0].arguments[1]).startsWith("error "));
	});

	it("schema conversion failure falls back without fetch or retry", async () => {
		const result = await generateStructured({
			task: "Say hi",
			input: { a: 1 },
			schema: z.bigint() as never,
			fallback: 0,
		});
		assert.equal(result, 0);
		assert.equal(calls.length, 0);
		assert.equal(warnCalls().length, 1);
		assert.ok(String(warnCalls()[0].arguments[1]).startsWith("error "));
	});

	it("never throws", async () => {
		globalThis.fetch = (() => {
			throw new Error("kaboom");
		}) as typeof fetch;
		const result = await request();
		assert.deepEqual(result, fallback);
		const reason = String(warnCalls()[0].arguments[1]);
		assert.ok(reason.startsWith("network ") || reason.startsWith("error "));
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
