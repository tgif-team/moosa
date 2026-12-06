import assert from "node:assert/strict";
import { afterEach, describe, it, mock } from "node:test";
import { chatWithTools, readContent } from "../src/lib/llm";

const realFetch = globalThis.fetch;

afterEach(() => {
	globalThis.fetch = realFetch;
	mock.restoreAll();
});

describe("readContent", () => {
	it("reads string content", () => {
		assert.equal(readContent("hi"), "hi");
	});

	it("joins text blocks and skips thinking", () => {
		assert.equal(
			readContent([
				{ type: "thinking", thinking: [{ type: "text", text: "hmm" }] },
				{ type: "text", text: "a b" },
			]),
			"a b",
		);
	});

	it("is undefined for anything else", () => {
		assert.equal(readContent(undefined), undefined);
		assert.equal(readContent(null), undefined);
		assert.equal(
			readContent([
				{ type: "thinking", thinking: [{ type: "text", text: "x" }] },
			]),
			undefined,
		);
	});
});

const opts = {
	model: "mistral-medium-latest",
	temperature: 0.6,
	messages: [{ role: "user" as const, content: "hi" }],
	tools: [],
	toolChoice: "any" as const,
	signal: AbortSignal.timeout(5_000),
};

describe("chatWithTools", () => {
	it("sends tools and reads tool calls from a reasoning reply", async () => {
		process.env.MISTRAL_API_KEY = "test-key";
		let body: Record<string, unknown> = {};
		globalThis.fetch = (async (
			_url: string | URL | Request,
			init?: RequestInit,
		) => {
			body = JSON.parse(String(init?.body));
			return new Response(
				JSON.stringify({
					choices: [
						{
							message: {
								content: [
									{ type: "thinking", thinking: [{ type: "text", text: "x" }] },
									{ type: "text", text: "ok" },
								],
								tool_calls: [
									{
										id: "abc123xyz",
										type: "function",
										function: {
											name: "spending",
											arguments: { from: "2026-11-01" },
										},
									},
								],
							},
						},
					],
				}),
				{ status: 200 },
			);
		}) as typeof fetch;
		const out = await chatWithTools(opts);
		assert.equal(body.tool_choice, "any");
		assert.equal(body.parallel_tool_calls, true);
		assert.equal(body.model, "mistral-medium-latest");
		assert.deepEqual(out, {
			content: "ok",
			toolCalls: [
				{
					id: "abc123xyz",
					name: "spending",
					arguments: '{"from":"2026-11-01"}',
				},
			],
		});
	});

	it("throws on a non-2xx and without a key", async () => {
		mock.method(console, "warn", () => {});
		process.env.MISTRAL_API_KEY = "test-key";
		globalThis.fetch = (async () =>
			new Response("busy", { status: 503 })) as unknown as typeof fetch;
		await assert.rejects(chatWithTools(opts), { message: "http 503" });
		delete process.env.MISTRAL_API_KEY;
		await assert.rejects(chatWithTools(opts), {
			message: "no MISTRAL_API_KEY",
		});
	});
});
