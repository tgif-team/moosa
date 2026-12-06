import assert from "node:assert/strict";
import { test } from "node:test";
import { moosaMessageSchema, type Pattern, patternSchema } from "@moosa/shared";
import { type SpeakDeps, speak } from "../../src/lib/moosa/speak";
import { patternBody } from "../../src/lib/notify/pattern-text";
import { found } from "../patterns/fixtures";

const ID = "00000000-0000-4000-8000-0000000000bb";
const GOAL = "00000000-0000-4000-8000-0000000000cc";
const trigger = { type: "pattern", patternId: ID, day: "2026-12-08" } as const;

const pattern = (over: Partial<Pattern> = {}): Pattern => ({
	...patternSchema.parse({
		...found(),
		id: ID,
		sentence: "stored sentence",
		verdict: "none",
		coveredByGoalId: null,
	}),
	...over,
});

const option = {
	placeId: "x",
	name: "Menza",
	price: { amount: "1500", currency: "HUF" },
	walkMinutes: 4,
	line: "Menza near campus has soup.",
};

function fakes(over: Partial<SpeakDeps> = {}) {
	const inserted: Record<string, unknown>[] = [];
	const delivered: string[] = [];
	const no = () => assert.fail("no model and no weekday gate");
	const deps: Partial<SpeakDeps> = {
		findPattern: async () => ({
			pattern: pattern(),
			goal: { id: GOAL, words: "less takeaway" },
		}),
		loadOption: async (_u, _at, category) => {
			assert.equal(category, "fast_food");
			return option;
		},
		insertMessage: async (row) => {
			inserted.push(row as Record<string, unknown>);
			return { id: ID, createdAt: new Date("2026-12-08T11:00:00Z") };
		},
		deliver: async (_u, content) => {
			delivered.push(content);
			return 3;
		},
		setSeq: async () => {},
		decide: no as unknown as SpeakDeps["decide"],
		ask: no,
		composeNudge: no,
		loadNow: no,
		...over,
	};
	return { deps, inserted, delivered };
}

test("a pattern heads-up is a nudge built from the pattern's numbers", async () => {
	const { deps, inserted, delivered } = fakes();
	const r = await speak("u1", trigger, {}, deps);
	assert.ok(r.sent && r.delivered);
	const message = moosaMessageSchema.parse(JSON.parse(delivered[0] as string));
	assert.equal(message.kind, "nudge");
	assert.equal(
		message.body,
		'Heads-up: 4 of your last 5 long Tuesdays included fast food, usually around 17:20. (You said: "less takeaway")',
	);
	assert.doesNotMatch(message.body, /Secret|3 900|SECRET/);
	assert.deepEqual(message.option, option);
	assert.deepEqual(inserted[0]?.trigger, trigger);
	assert.equal(inserted[0]?.goalId, GOAL);
	assert.deepEqual(inserted[0]?.decision, {
		outcome: "fast_food",
		goalWords: "less takeaway",
		option,
	});
});

test("no goal, no usual time, no place", async () => {
	const { deps, inserted } = fakes({
		findPattern: async () => ({
			pattern: pattern({ typicalTime: null }),
			goal: null,
		}),
		loadOption: async () => {
			throw new Error("down");
		},
	});
	const r = await speak("u1", trigger, {}, deps);
	assert.ok(r.sent);
	assert.equal(
		r.message.body,
		"Heads-up: 4 of your last 5 long Tuesdays included fast food.",
	);
	assert.equal(r.message.goalWords, null);
	assert.deepEqual(inserted[0]?.decision, {
		outcome: "fast_food",
		goalWords: null,
	});
});

test("gone or fine: nothing is written", async () => {
	for (const result of [
		null,
		{ pattern: pattern({ verdict: "fine" }), goal: null },
	]) {
		const { deps, inserted } = fakes({ findPattern: async () => result });
		const r = await speak("u1", trigger, {}, deps);
		assert.deepEqual(r, { sent: false, reason: "not_found" });
		assert.equal(inserted.length, 0);
	}
});

test("care patterns keep their words; the body stays within 300", () => {
	const sentence =
		"You trained on 4 days in the last 6 weeks and grabbed fast food on 3 of them. Going counts. For next time, you could pack something to eat for after training.";
	const care = pattern({
		sentence,
		care: {
			kind: "training_day",
			question: "?",
			option: { line: "You could.", source: "idea", sourceNote: "n" },
		},
	});
	assert.equal(patternBody(care, null), sentence);
	const long = patternBody(
		{ ...care, sentence: `${sentence} ${"More words here. ".repeat(20)}` },
		"x".repeat(200),
	) as string;
	assert.ok(long.length <= 300 && long.startsWith(sentence));
	assert.ok(long.endsWith("."));
});

test("goal words with a banned word are not quoted back", () => {
	const body = patternBody(pattern(), "stop being lazy") as string;
	assert.doesNotMatch(body, /lazy|You said/);
});

test("the purchase loop reads a pattern heads-up like any nudge", async () => {
	const outcomes: string[] = [];
	const { deps } = fakes({
		findTransaction: async () => ({
			id: "t",
			amount: "2000",
			currency: "HUF",
			merchantName: "Burger",
			category: "fast_food",
		}),
		openNudge: async () => ({
			id: "n",
			goalWords: null,
			usualCategory: "fast_food",
			goalId: null,
		}),
		aiOn: async () => true,
		decide: (async () => ({
			loop: { choice: "repeated", confidence: 0.9 },
		})) as unknown as SpeakDeps["decide"],
		setOutcome: async (_id, o) => {
			outcomes.push(o);
		},
	});
	await speak("u1", { type: "purchase", transactionId: "t" }, {}, deps);
	assert.deepEqual(outcomes, ["ignored"]);
});
