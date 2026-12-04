// Run from the repo root:
//   pnpm --filter @moosa/api exec tsx --test test/pause.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Goal } from "@moosa/shared";
import { buildPauseQuestion } from "../src/lib/pause/question";
import {
	inferCategory,
	matchGoals,
	normalizeSite,
	type PastReflection,
	rulesQuestion,
} from "../src/lib/pause/rules";

const id = "00000000-0000-0000-0000-000000000001";

const fitness: Goal = {
	id,
	type: "swap",
	originalWords: "After the gym I want a protein shake instead of a burger",
	situation: "after the gym",
	avoid: "burger",
	prefer: "protein shake",
};
const getFit: Goal = {
	id,
	type: "limit",
	originalWords: "I want to get fit and spend max 20k a month on takeaway",
	subject: "takeaway",
	cap: { amount: "20000", currency: "HUF" },
	period: "month",
};
const delivery: Goal = {
	id,
	type: "limit",
	originalWords: "Spend less on food delivery.",
	subject: "food delivery",
	cap: { amount: "15000", currency: "HUF" },
	period: "week",
};
const hungarian: Goal = {
	id,
	type: "swap",
	originalWords: "Kevesebb ételrendelés, több főzés",
	situation: "este",
	avoid: "ételrendelés",
	prefer: "főzés otthon",
};
const saving: Goal = {
	id,
	type: "save_toward",
	originalWords: "Save 300k for Lisbon in summer",
	target: { amount: "300000", currency: "HUF" },
	by: "2027-06-01",
};

const ask = (
	site: string,
	items: string[],
	goals: Goal[],
	history: PastReflection[] = [],
) => rulesQuestion({ site, itemNames: items, goals, history });

test("normalizeSite strips scheme, www and paths", () => {
	assert.equal(normalizeSite("https://www.Wolt.com/hu/checkout"), "wolt.com");
	assert.equal(normalizeSite("myprotein.hu"), "myprotein.hu");
});

test("inferCategory: sites and item names, EN + HU", () => {
	assert.equal(
		inferCategory("wolt.com", ["Big Mac menü"]).category,
		"fast_food",
	);
	assert.deepEqual(inferCategory("wolt.com", ["Big Mac menü"]).tags, [
		"fast_food",
		"delivery",
	]);
	assert.equal(inferCategory("wolt.com", ["Pad thai"]).category, "delivery");
	assert.equal(
		inferCategory("myprotein.hu", ["Impact Whey 1kg"]).category,
		"fitness",
	);
	assert.equal(
		inferCategory("shop.example", ["Csokis fehérjepor 1 kg"]).category,
		"fitness",
	);
	assert.equal(
		inferCategory("ikea.com", ["KIVIK kanapé"]).category,
		"furniture",
	);
	assert.equal(
		inferCategory("shop.example", ["3-seat sofa, grey"]).category,
		"furniture",
	);
	assert.equal(
		inferCategory("alza.hu", ["AirPods Pro 2"]).category,
		"electronics",
	);
	assert.equal(inferCategory("zalando.hu", ["Hoodie"]).category, "clothing");
	assert.equal(
		inferCategory("tesco.hu", ["Fagyasztott pizza", "Tej 2,8%"]).category,
		"groceries",
	);
	assert.equal(inferCategory("unknown.shop", ["Thing"]).category, "other");
	// "Delivery fee" on a furniture shop is not food delivery.
	assert.deepEqual(inferCategory("ikea.com", ["Sofa", "Delivery fee"]).tags, [
		"furniture",
	]);
});

test("acceptance: protein powder with a fitness goal is aligned", () => {
	const r = ask("myprotein.hu", ["Impact Whey Protein 1kg"], [fitness]);
	assert.equal(r.alignment, "aligned");
	assert.equal(r.goalWords, fitness.originalWords);
	assert.match(r.question, /fits your goal/);
	assert.match(r.question, /budget/);
	assert.match(r.question, /habit/);
});

test("aligned through the goal's wider theme (get fit), not its limit", () => {
	const r = ask("gymbeam.hu", ["Creatine monohydrate"], [getFit]);
	assert.equal(r.alignment, "aligned");
	assert.equal(r.goalWords, getFit.originalWords);
});

test("acceptance: McDonald's delivery with a relevant goal is off goal", () => {
	for (const goal of [delivery, fitness, getFit, hungarian]) {
		const r = ask("wolt.com", ["McDonald's Big Mac menü"], [goal]);
		assert.equal(r.alignment, "off_goal", goal.originalWords);
		assert.equal(r.goalWords, goal.originalWords);
		assert.match(r.question, /something you really want/);
	}
	const direct = ask("mcdonalds.hu", ["Big Mac"], [delivery]);
	assert.equal(direct.alignment, "off_goal");
});

test("a couch while saving is off goal and asks if it can wait", () => {
	const r = ask("ikea.com", ["KIVIK sofa"], [saving]);
	assert.equal(r.alignment, "off_goal");
	assert.match(r.question, /saving toward “Save 300k for Lisbon in summer”/);
	assert.match(r.question, /can it wait/);
});

test("groceries while saving stay neutral", () => {
	const r = ask("tesco.hu", ["Tej", "Kenyér"], [saving]);
	assert.equal(r.alignment, "neutral");
	assert.equal(r.goalWords, null);
});

test("HU swap goal: groceries fit 'more cooking'", () => {
	const r = ask("kifli.hu", ["Csirkemell", "Rizs"], [hungarian]);
	assert.equal(r.alignment, "aligned");
});

test("acceptance: no goals is neutral with an open question", () => {
	const r = ask("wolt.com", ["Big Mac"], []);
	assert.equal(r.alignment, "neutral");
	assert.equal(r.goalWords, null);
	assert.match(r.question, /\?$/);
	assert.match(r.question, /really want/);
});

test("unrelated goals stay neutral", () => {
	const r = ask("alza.hu", ["USB-C cable"], [delivery]);
	assert.equal(r.alignment, "neutral");
});

test("matchGoals prefers limit/avoid over prefer", () => {
	const m = matchGoals(["fast_food", "delivery"], [fitness, delivery]);
	assert.equal(m.alignment, "off_goal");
});

const past = (
	decision: "left" | "continued",
	category = "fast_food",
	site = "wolt.com",
): PastReflection => ({ category, site, decision, createdAt: new Date() });

test("past reflections on similar purchases shape the question", () => {
	const once = ask("wolt.com", ["Big Mac"], [delivery], [past("left")]);
	assert.match(
		once.question,
		/^Last time you paused on fast food, you chose to leave it\./,
	);
	const many = ask(
		"foodora.hu",
		["Whopper"],
		[delivery],
		[past("left"), past("continued"), past("left")],
	);
	assert.match(
		many.question,
		/paused on fast food 3 times before and left it 2 of them/,
	);
	// Same site counts even when the category differs.
	const site = ask("wolt.com", ["Pad thai"], [], [past("continued")]);
	assert.match(
		site.question,
		/Last time you paused on wolt\.com, you went ahead/,
	);
	// Unrelated history is ignored.
	const none = ask("ikea.com", ["Sofa"], [], [past("left")]);
	assert.doesNotMatch(none.question, /Last time/);
});

test("copy never shames or talks about bodies", () => {
	const cases = [
		ask("myprotein.hu", ["Whey"], [fitness]),
		ask("wolt.com", ["Big Mac"], [delivery], [past("continued")]),
		ask("ikea.com", ["Sofa"], [saving]),
		ask("unknown.shop", ["Thing"], []),
		ask("zara.com", ["Jeans"], [delivery]),
	];
	for (const c of cases) {
		assert.doesNotMatch(
			c.question,
			/calorie|diet|weight|fat|lazy|shame|guilt|should(n't| not)|bad/i,
		);
		assert.ok(c.question.length <= 280);
	}
});

const input = {
	site: "myprotein.hu",
	itemNames: ["Impact Whey"],
	goals: [fitness],
	history: [],
	total: { amount: "12990", currency: "HUF" },
};

test("buildPauseQuestion: default stub LLM falls back to rules", async () => {
	const q = await buildPauseQuestion(input);
	assert.equal(q.source, "rules");
	assert.equal(q.alignment, "aligned");
});

test("buildPauseQuestion: slow LLM times out to rules quickly", async () => {
	const start = Date.now();
	const q = await buildPauseQuestion(input, {
		timeoutMs: 100,
		llm: () => new Promise((r) => setTimeout(() => r(null), 5000).unref()),
	});
	assert.equal(q.source, "rules");
	assert.ok(Date.now() - start < 500);
});

test("buildPauseQuestion: failing or bad LLM output falls back", async () => {
	const thrown = await buildPauseQuestion(input, {
		llm: async () => {
			throw new Error("down");
		},
	});
	assert.equal(thrown.source, "rules");
	const shaming = await buildPauseQuestion(input, {
		llm: async () => ({
			alignment: "aligned",
			question: "Think about the calories before you buy this?",
		}),
	});
	assert.equal(shaming.source, "rules");
});

test("buildPauseQuestion: LLM rewords, but a rules goal match keeps its alignment", async () => {
	let seen: unknown;
	const q = await buildPauseQuestion(input, {
		llm: async (i) => {
			seen = i;
			return {
				alignment: "off_goal",
				question: "This fits your gym habit. Within budget this week?",
			};
		},
	});
	assert.equal(q.source, "llm");
	assert.equal(q.alignment, "aligned");
	assert.equal(
		q.question,
		"This fits your gym habit. Within budget this week?",
	);
	// Only minimal structured data reaches the LLM.
	assert.deepEqual(Object.keys(seen as object).sort(), [
		"category",
		"goals",
		"itemNames",
		"rules",
		"similarPauses",
		"site",
		"total",
	]);
});
