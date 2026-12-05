import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import { decide } from "../src/lib/decide";
import { categorize, notificationCategory } from "../src/lib/notification";

const realFetch = globalThis.fetch;

let calls: { url: string; init: RequestInit }[];
let queue: (Response | Error)[];

const ok = (answers: unknown) =>
	new Response(JSON.stringify({ model: "clef-flash", answers }), {
		status: 200,
	});

const questions = {
	risky: { type: "noul", instructions: "Is this a risky purchase?" },
	kind: {
		type: "choice",
		criteria: { food: "meals", other: null },
	},
} as const;

const fallback = {
	risky: { type: "noul", noul: 0.5 },
	kind: {
		type: "choice",
		choice: "other",
		confidence: 0,
		probabilities: { other: 1 },
	},
} as const;

const good = {
	risky: { type: "noul", noul: 0.07 },
	kind: {
		type: "choice",
		choice: "food",
		confidence: 0.9,
		probabilities: { food: 0.9, other: 0.1 },
	},
};

beforeEach(() => {
	process.env.DECISION_API_KEY = "test-key";
	delete process.env.DECISION_BASE_URL;
	delete process.env.DECISION_MODEL;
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

describe("decide", () => {
	it("no key returns fallback without fetch", async () => {
		delete process.env.DECISION_API_KEY;
		const result = await decide({ state: "x", questions, fallback });
		assert.deepEqual(result, fallback);
		assert.equal(calls.length, 0);
	});

	it("posts to systemone and returns answers", async () => {
		queue.push(ok(good));
		const result = await decide({ state: "x", questions, fallback });
		assert.deepEqual(result, good);
		assert.equal(calls[0]?.url, "https://api.berget.ai/v1/systemone");
		const body = JSON.parse(String(calls[0]?.init.body));
		assert.equal(body.model, "clef-flash");
		assert.deepEqual(body.questions, questions);
		const headers = calls[0]?.init.headers as Record<string, string>;
		assert.equal(headers.Authorization, "Bearer test-key");
	});

	it("env overrides base url and model", async () => {
		process.env.DECISION_BASE_URL = "https://example.test/api/v1";
		process.env.DECISION_MODEL = "other";
		queue.push(ok(good));
		await decide({ state: "x", questions, fallback });
		assert.equal(calls[0]?.url, "https://example.test/api/v1/systemone");
		assert.equal(JSON.parse(String(calls[0]?.init.body)).model, "other");
	});

	it("retries once on 5xx", async () => {
		queue.push(new Response("boom", { status: 503 }), ok(good));
		assert.deepEqual(await decide({ state: "x", questions, fallback }), good);
		assert.equal(calls.length, 2);
	});

	it("4xx returns fallback without retry", async () => {
		queue.push(new Response("no", { status: 401 }));
		assert.deepEqual(
			await decide({ state: "x", questions, fallback }),
			fallback,
		);
		assert.equal(calls.length, 1);
	});

	it("missing answer returns fallback", async () => {
		queue.push(ok({ risky: good.risky }));
		assert.deepEqual(
			await decide({ state: "x", questions, fallback }),
			fallback,
		);
	});

	it("wrong answer type returns fallback", async () => {
		queue.push(ok({ ...good, risky: good.kind }));
		assert.deepEqual(
			await decide({ state: "x", questions, fallback }),
			fallback,
		);
	});

	it("choice outside criteria returns fallback", async () => {
		queue.push(ok({ ...good, kind: { ...good.kind, choice: "nope" } }));
		assert.deepEqual(
			await decide({ state: "x", questions, fallback }),
			fallback,
		);
	});

	it("noul outside 0..1 returns fallback", async () => {
		queue.push(ok({ ...good, risky: { type: "noul", noul: 1.5 } }));
		assert.deepEqual(
			await decide({ state: "x", questions, fallback }),
			fallback,
		);
	});

	it("blank env falls back to defaults", async () => {
		process.env.DECISION_BASE_URL = "";
		process.env.DECISION_MODEL = "";
		queue.push(ok(good));
		await decide({ state: "x", questions, fallback });
		assert.equal(calls[0]?.url, "https://api.berget.ai/v1/systemone");
	});

	it("parses a score answer", async () => {
		const q = {
			impulse: {
				type: "score",
				criteria: ["planned", "neutral", "impulsive"],
			},
		} as const;
		const answer = {
			type: "score",
			score: 1.0697,
			confidence: 0.8017,
			legend: { "0": "planned", "1": "neutral", "2": "impulsive" },
			probabilities: { "0": 0.06, "1": 0.8, "2": 0.13 },
		};
		queue.push(ok({ impulse: answer }));
		const result = await decide({
			state: "x",
			questions: q,
			fallback: { impulse: { type: "score", score: 1, confidence: 0 } },
		});
		assert.equal(result.impulse.score, 1.0697);
	});

	it("garbage body returns fallback", async () => {
		queue.push(new Response("<html>", { status: 200 }));
		assert.deepEqual(
			await decide({ state: "x", questions, fallback }),
			fallback,
		);
	});
});

describe("categorize", () => {
	const pick = (choice: string, confidence: number) =>
		ok({
			category: {
				type: "choice",
				choice,
				confidence,
				probabilities: { [choice]: confidence },
			},
		});

	it("returns a confident choice and sends only the merchant", async () => {
		queue.push(pick("groceries", 0.92));
		assert.equal(await categorize("N&T SZUPER DISZKONT"), "groceries");
		const body = JSON.parse(String(calls[0]?.init.body));
		assert.deepEqual(body.state, { merchant: "N&T SZUPER DISZKONT" });
		assert.ok("other" in body.questions.category.criteria);
	});

	it("keeps a choice at 0.3", async () => {
		queue.push(pick("groceries", 0.3));
		assert.equal(await categorize("PENNY MARKET"), "groceries");
	});

	it("turns a choice under 0.3 into other", async () => {
		queue.push(pick("restaurant", 0.18));
		assert.equal(await categorize("MOL TOLTOALLOMAS"), "other");
	});

	it("no key falls back to other", async () => {
		delete process.env.DECISION_API_KEY;
		assert.equal(await categorize("XY KFT"), "other");
		assert.equal(calls.length, 0);
	});
});

// #141: an injected notification's merchant text goes to the decision model
// only while "Let the AI read your purchase details" is on.
describe("notificationCategory", () => {
	const unknown = { merchantRaw: "XY KFT", category: null };

	it("switch off: an unknown merchant stays without a category, nothing sent", async () => {
		assert.equal(await notificationCategory(unknown, async () => false), null);
		assert.equal(calls.length, 0);
	});

	it("switch on: the merchant goes to the decision model as before", async () => {
		queue.push(
			ok({
				category: {
					type: "choice",
					choice: "groceries",
					confidence: 0.9,
					probabilities: { groceries: 0.9 },
				},
			}),
		);
		assert.equal(
			await notificationCategory(unknown, async () => true),
			"groceries",
		);
		assert.deepEqual(JSON.parse(String(calls[0]?.init.body)).state, {
			merchant: "XY KFT",
		});
	});

	it("a merchant the rules know needs neither the switch nor the model", async () => {
		let asked = false;
		const known = { merchantRaw: "BURGER KING 123", category: "fast_food" };
		assert.equal(
			await notificationCategory(known, async () => {
				asked = true;
				return true;
			}),
			"fast_food",
		);
		assert.equal(asked, false);
		assert.equal(calls.length, 0);
	});
});
