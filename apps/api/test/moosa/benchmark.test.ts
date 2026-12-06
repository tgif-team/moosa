import assert from "node:assert/strict";
import { test } from "node:test";
import { MOOSA_QUESTION_MAX } from "@moosa/shared";
import {
	ASK_FALLBACK,
	type AskDeps,
	type AskOutcome,
	answerFor,
	buildPack,
	NO_ACTION,
	NO_LOOKUP,
	NO_REFS,
} from "../../src/lib/moosa/ask";
import type { NowContext } from "../../src/lib/moosa/now";
import {
	AT,
	buildPersona,
	type Json,
	PERSON_NAME,
	personaReportData,
	QUESTIONS,
	type Question,
	USER,
} from "./benchmark";

const now = {
	at: "2026-12-06T17:00:00.000Z",
	context: {
		weekday: "Sunday",
		timeOfDay: "evening",
		hoursBooked: 0,
		lastEventEnd: null,
		workoutToday: false,
		hoursSinceLastFoodPurchase: 5,
		deadlineWithin48h: false,
	},
	goals: [],
	spentToday: { amount: "2900.00", currency: "HUF" },
	nudgesToday: 0,
	similar: { matched: 0, of: 0, outcome: null, label: null, longDay: false },
} as unknown as NowContext;
const pack = buildPack(now, null, [], []);

const topic = (choice: string, confidence = 0.9) =>
	(async () => ({
		topic: { type: "choice", choice, confidence, probabilities: {} },
	})) as unknown as AskDeps["decide"];

const INVENTED = "987 654 Ft";

type Mode = "good" | "down" | "invent";
type Run = {
	outcome: AskOutcome;
	asks: Record<string, unknown>[];
	report: Json;
};

/** Everything any model was given, for the name check. */
const allInputs: Record<string, unknown>[] = [];

type Asked = {
	question: string;
	history?: Question["history"];
};

async function run(
	q: Asked,
	mode: Mode,
	reply?: (r: Json) => string,
	topicChoice = "own",
): Promise<Run> {
	const asks: Record<string, unknown>[] = [];
	const thread = q.history
		? [
				{
					seq: 1,
					senderId: USER,
					time: new Date(
						AT.getTime() - q.history.minutesAgo * 60_000,
					).toISOString(),
					content: q.history.question,
				},
			]
		: [];
	const deps: AskDeps = {
		thread: async () => thread,
		aiOn: async () => true,
		decide: topic(topicChoice),
		loadPack: async () => ({ pack, refs: NO_REFS }),
		ask: async (input) => {
			asks.push(input);
			allInputs.push(input);
			if (mode === "down") return null;
			const body =
				mode === "good"
					? (reply as (r: Json) => string)(input.report as Json)
					: `You spent ${INVENTED} in that period.`;
			return { kind: "answer", body, lookup: NO_LOOKUP, action: NO_ACTION };
		},
		lookup: async () => ({}),
		deliver: async () => undefined,
		draft: (async () => ({ goals: [] })) as unknown as AskDeps["draft"],
		reportData: personaReportData(),
	};
	const outcome = await answerFor(
		USER,
		q.question,
		deps,
		AT,
		q.history ? 2 : undefined,
	);
	return { outcome, asks, report: (asks[0]?.report ?? {}) as Json };
}

const cache = new Map<string, Promise<Run>>();
const runOf = (q: Question, mode: Mode, topicChoice = "own") => {
	const key = `${q.id}:${mode}:${topicChoice}`;
	let p = cache.get(key);
	if (!p) {
		p = run(q, mode, q.reply, topicChoice);
		cache.set(key, p);
	}
	return p;
};

// ---------------------------------------------------------------------------
// The four proofs, as functions so the summary can count them.

async function proveReport(q: Question) {
	const { asks, report } = await runOf(q, "good");
	assert.ok(asks.length >= 1, "the model was asked");
	assert.equal(asks[0]?.language, q.lang, "language");
	assert.equal(report.from, q.period.from, "report.from");
	assert.equal(report.to, q.period.to, "report.to");
	q.check(report);
}

async function proveModelAnswer(q: Question) {
	const { outcome, asks } = await runOf(q, "good");
	assert.equal(asks.length, 1, "no retry needed");
	assert.equal(outcome.reason, "answered");
	assert.equal(outcome.by, "mistral");
	assert.equal(outcome.body, q.reply((asks[0] as Json).report as Json));
}

async function proveRulesAnswer(q: Question) {
	const { outcome } = await runOf(q, "down");
	assert.notEqual(outcome.body, ASK_FALLBACK, "not the fallback");
	assert.equal(outcome.reason, "answered");
	assert.equal(outcome.by, "rules");
	assert.ok(outcome.body.includes(q.key), `"${outcome.body}" holds ${q.key}`);
}

async function proveInventedRefused(q: Question) {
	const { outcome, asks } = await runOf(q, "invent");
	assert.equal(asks.length, 2, "asked once, then retried once");
	assert.ok(asks[1]?.refused, "the retry says why it was refused");
	assert.ok(!outcome.body.includes("987"), "no invented number goes out");
	assert.ok(!outcome.body.includes("654"));
}

const PROOFS: [string, (q: Question) => Promise<void>][] = [
	["report holds the right facts", proveReport],
	["model answer passes the guard", proveModelAnswer],
	["model down: answered by rules", proveRulesAnswer],
	["invented number refused and retried", proveInventedRefused],
];

for (const q of QUESTIONS) {
	for (const [name, prove] of PROOFS) test(`Q${q.id} ${name}`, () => prove(q));
	if (q.alsoAdviceTopic)
		test(`Q${q.id} still answered when the topic check says advice at 0.9`, async () => {
			const { outcome, asks, report } = await runOf(q, "good", "advice");
			assert.equal(outcome.reason, "answered");
			assert.equal(outcome.by, "mistral");
			assert.equal(outcome.body, q.reply(report));
			assert.equal(asks.length, 1);
			const down = await run(q, "down", undefined, "advice");
			assert.equal(down.outcome.reason, "answered");
			assert.equal(down.outcome.by, "rules");
		});
}

// ---------------------------------------------------------------------------
// Fixture and privacy.

test("the fixture is what the benchmark says it is", () => {
	const p = buildPersona();
	const text = JSON.stringify([p.rows, [...p.days], p.specialDays]);
	for (const part of [PERSON_NAME, "Kovács", "Kovacs", "Bence"])
		assert.ok(!text.includes(part), `fixture has no "${part}"`);
	assert.equal(p.firstDay, "2026-09-01");
	assert.equal(
		p.rows.filter((r) => r.shop === "Bank transfer" && r.category === null)
			.length,
		2,
	);
	assert.ok(p.rows.some((r) => r.fixedCost && r.category === "rent"));
});

test("a person's name never reaches any model input", async () => {
	for (const q of QUESTIONS)
		for (const mode of ["good", "down", "invent"] as const)
			await runOf(q, mode);
	assert.ok(allInputs.length >= QUESTIONS.length * 3);
	for (const input of allInputs) {
		const text = JSON.stringify(input);
		for (const part of [PERSON_NAME, "Kovács", "Kovacs", "Bence"])
			assert.ok(!text.includes(part), `model input has no "${part}"`);
	}
});

// ---------------------------------------------------------------------------
// Chips.

const chipsByQuestion = new Map<number, string[]>();
async function chipsOf(q: Question): Promise<string[]> {
	const cached = chipsByQuestion.get(q.id);
	if (cached) return cached;
	const { outcome } = await runOf(q, "good");
	const chips = outcome.chips ?? [];
	chipsByQuestion.set(q.id, chips);
	return chips;
}

test("chips: at most 3, short, never the question just asked", async () => {
	for (const q of QUESTIONS) {
		const chips = await chipsOf(q);
		assert.ok(chips.length >= 1, `Q${q.id} has chips`);
		assert.ok(chips.length <= 3, `Q${q.id} has at most 3 chips`);
		for (const chip of chips) {
			assert.ok(chip.length <= 300, `Q${q.id}: "${chip}" is too long`);
			assert.ok(chip.length <= MOOSA_QUESTION_MAX);
			assert.notEqual(
				chip.toLowerCase(),
				q.question.toLowerCase(),
				`Q${q.id} suggests its own question`,
			);
		}
	}
});

test("chips: every distinct chip is answered with the model down", async () => {
	const distinct = new Set<string>();
	for (const q of QUESTIONS) for (const c of await chipsOf(q)) distinct.add(c);
	assert.ok(distinct.size >= 3);
	const failures: string[] = [];
	for (const chip of distinct) {
		const { outcome } = await run({ question: chip }, "down");
		if (outcome.reason !== "answered" || outcome.body === ASK_FALLBACK)
			failures.push(`"${chip}" -> ${outcome.reason}: ${outcome.body}`);
	}
	assert.deepEqual(failures, []);
});

// ---------------------------------------------------------------------------
// The score.

test("summary: all 25 questions are correct", async () => {
	assert.equal(QUESTIONS.length, 25);
	const wrong: string[] = [];
	let correct = 0;
	for (const q of QUESTIONS) {
		const failed: string[] = [];
		for (const [name, prove] of PROOFS) {
			try {
				await prove(q);
			} catch (e) {
				failed.push(`${name}: ${e instanceof Error ? e.message : String(e)}`);
			}
		}
		if (failed.length === 0) correct += 1;
		else wrong.push(`Q${q.id} "${q.question}"\n  ${failed.join("\n  ")}`);
	}
	console.info(`benchmark: ${correct}/25 correct`);
	assert.equal(correct, 25, `\n${wrong.join("\n")}`);
});

// Answers must be about the persona, not the shared fakes.
test("the answers for money questions are never the fallback", async () => {
	for (const q of QUESTIONS) {
		const good = await runOf(q, "good");
		assert.notEqual(good.outcome.body, ASK_FALLBACK, `Q${q.id}`);
	}
});

// #224 live run: questions asked back to back must not inherit the last
// one's period or topic unless they continue it.
test("back to back: a new question does not inherit the last one's topic", async () => {
	const after = (previous: string, question: string) =>
		run({ question, history: { question: previous, minutesAgo: 1 } }, "down");
	const most = await after(
		"Am I spending more at Wolt than usual?",
		"What did I spend most on this month?",
	);
	assert.equal(most.report.focus, undefined);
	assert.equal(most.report.from, "2026-12-01");
	const weekday = await after(
		"How much did I spend yesterday?",
		"Which weekday do I spend the most on?",
	);
	assert.notEqual(weekday.report.kind, "day");
	assert.ok(weekday.report.weekdays);
	const november = await after(
		"How much did I spend on delivery in October?",
		"How was my November?",
	);
	assert.equal(november.report.focus, undefined);
	assert.equal(november.report.from, "2026-11-01");
	const followUp = await after(
		"How much did I spend on delivery in November?",
		"and in October?",
	);
	assert.equal(
		(followUp.report.focus as { what: string }).what,
		"food delivery",
	);
	assert.equal(followUp.report.from, "2026-10-01");
});
