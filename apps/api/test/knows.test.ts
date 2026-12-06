import assert from "node:assert/strict";
import { test } from "node:test";
import {
	type HabitSummary,
	knowsResponseSchema,
	NOTICED_HABIT_LIMITS,
} from "@moosa/shared";
import { buildKnows, type KnowsInput, knowsFor } from "../src/lib/knows";

const ID = [0, 1, 2, 3, 4].map(
	(n) => `00000000-0000-4000-8000-00000000000${n}`,
);
const EMPTY: KnowsInput = {
	habits: [],
	patterns: [],
	answers: [],
	pauses: [],
	summary: null,
	people: [],
	budget: null,
	groups: [],
	pairs: [],
};
const h = (id: string, answer: string | null) => ({
	id,
	kind: "weekday",
	text: "Sundays are your biggest food delivery day.",
	evidence: "9 of the last 12 Sundays",
	answer,
});
const p = (id: string, verdict: KnowsInput["patterns"][number]["verdict"]) => ({
	id,
	active: true,
	verdict,
	category: "fast_food",
	label: "long Tuesdays",
	matched: 4,
	of: 5,
});
const summary = (over: Partial<HabitSummary>): HabitSummary =>
	({
		currency: "HUF",
		daysCovered: 42,
		usualMonthlyFlexible: 142000,
		usualPerWeekday: {
			mon: 1000,
			tue: 1000,
			wed: 1000,
			thu: 1000,
			fri: 7400,
			sat: 1000,
			sun: 1000,
		},
		topCategories: [
			{
				category: "delivery",
				label: "Food delivery",
				amount: 30000,
				share: 0.23,
				purchases: 6,
			},
		],
		learning: { daysWithData: 42, purchases: 100, stage: "full" },
		...over,
	}) as HabitSummary;

const lines = (over: Partial<KnowsInput>) =>
	buildKnows({ ...EMPTY, ...over }).lines;

test("nothing learned gives an empty, valid profile", () => {
	assert.deepEqual(knowsResponseSchema.parse(buildKnows(EMPTY)), {
		lines: [],
		asking: [],
	});
});

test("habits: yes is a line with a way back, no is gone, unanswered is asked", () => {
	const out = buildKnows({
		...EMPTY,
		habits: [h(ID[1], "yes"), h(ID[2], "no"), h(ID[3], null)],
	});
	assert.deepEqual(
		out.lines.map((l) => l.id),
		[`habit:${ID[1]}`],
	);
	assert.deepEqual(out.lines[0]?.remove, { type: "habit", id: ID[1] });
	assert.equal(
		out.lines[0]?.source,
		"Noticed in your purchases. You said yes.",
	);
	assert.deepEqual(
		out.asking.map((x) => x.id),
		[ID[3]],
	);
});

test("patterns: a not-me answer is remembered, and Moosa will not show it again", () => {
	const [notMe] = lines({ patterns: [p(ID[1], "not_me")] });
	assert.equal(
		notMe?.text,
		"Fast food on long Tuesdays isn't you. Moosa won't show it again.",
	);
	assert.equal(notMe?.evidence, "4 of your last 5 long Tuesdays");
});

test("patterns: fine and yes read differently; a faded one keeps its line without evidence", () => {
	const [fine, yes, faded] = lines({
		patterns: [
			p(ID[1], "fine"),
			p(ID[2], "yes"),
			{ ...p(ID[3], "tweak"), active: false },
			p(ID[4], "none"),
		],
	});
	assert.equal(fine?.text, "Fast food on long Tuesdays is fine for you.");
	assert.equal(fine?.evidence, "4 of your last 5 long Tuesdays");
	assert.equal(
		fine?.effect,
		"Counts as a treat on purpose in your score, up to any limit you've set for it. Moosa doesn't nudge about it.",
	);
	assert.equal(yes?.text, "You want to change fast food on long Tuesdays.");
	assert.equal(faded?.evidence, null);
	assert.deepEqual(faded?.remove, { type: "pattern", id: ID[3] });
	assert.equal(lines({ patterns: [p(ID[4], "none")] }).length, 0);
});

test("answers need three, name the commonest, and break a tie by the kinds' order", () => {
	assert.equal(lines({ answers: ["planned", "treat"] }).length, 0);
	const [line] = lines({ answers: ["treat", "planned", "planned", "impulse"] });
	assert.equal(
		line?.text,
		"When Moosa asked what was behind a purchase, you most often said: Planned it.",
	);
	assert.equal(line?.evidence, "2 of 4 answers");
	assert.match(
		lines({ answers: ["treat", "planned", "impulse"] })[0]?.text ?? "",
		/Planned it\.$/,
	);
});

test("pauses count what was left and quote the newest reason, cut short", () => {
	const [line] = lines({
		pauses: [
			{ decision: "left", reason: "r".repeat(300) },
			{ decision: "continued", reason: "need it" },
		],
	});
	assert.equal(line?.text, "At checkout you left it 1 of 2 times.");
	assert.ok((line?.evidence ?? "").length <= 120);
	assert.equal(line?.link, "pauses");
	assert.equal(
		lines({ pauses: [{ decision: "continued", reason: "" }] })[0]?.text,
		"At checkout you left it 0 of 1 time.",
	);
	assert.equal(
		lines({ pauses: [{ decision: "continued", reason: "" }] })[0]?.evidence,
		null,
	);
});

test("the usual needs a currency and a finished learning stage", () => {
	const usual = lines({ summary: summary({}) });
	assert.deepEqual(
		usual.map((l) => l.id),
		["usual:month", "usual:weekday", "usual:category"],
	);
	assert.equal(
		usual[0]?.text,
		"Your usual month is about 142 000 Ft, not counting rent and bills.",
	);
	assert.equal(usual[1]?.text, "Fridays are your biggest day, about 7 400 Ft.");
	assert.equal(usual[2]?.text, "Most goes to food delivery (23%).");
	assert.equal(usual[0]?.source, "From 42 days of purchases.");
	assert.equal(lines({ summary: summary({ currency: null }) }).length, 0);
	assert.equal(
		lines({
			summary: summary({
				learning: { daysWithData: 3, purchases: 4, stage: "learning" },
			}),
		}).length,
		0,
	);
});

test("one source failing leaves the others standing", async (t) => {
	const warn = t.mock.method(console, "warn", () => {});
	const out = await knowsFor("u1", {
		habits: async () => {
			throw new Error("db");
		},
		patterns: async () => [p(ID[1], "fine")],
		answers: async () => [],
		pauses: async () => [],
		summary: async () => null,
		people: async () => [],
		budget: async () => null,
		commitments: async () => [],
		groups: async () => [],
		pairs: async () => [],
		days: async () => null,
	});
	assert.deepEqual(
		out.lines.map((l) => l.id),
		[`pattern:${ID[1]}`],
	);
	assert.equal(warn.mock.callCount(), 1);
});

test("every profile parses, whatever the text", () => {
	const out = buildKnows({
		...EMPTY,
		habits: [
			{
				id: ID[1],
				kind: "weird",
				text: "“q”".repeat(100),
				evidence: "e".repeat(300),
				answer: "yes",
			},
			{ id: ID[2], kind: "weird", text: "t", evidence: "e", answer: null },
		],
	});
	assert.doesNotThrow(() => knowsResponseSchema.parse(out));
});

test("an answer about a person reads with its effect and can be taken back", () => {
	const out = buildKnows({
		...EMPTY,
		people: [
			{
				key: "kovacsanna",
				direction: "out",
				category: "restaurant",
				note: "flatmate, we split dinner",
				name: "Kovács Anna",
				count: 3,
			},
			{
				key: "kovacsanna",
				direction: "in",
				category: "paid_back",
				note: null,
				name: "Kovács Anna",
				count: 1,
			},
			{
				key: "nagybela",
				direction: "out",
				category: "transfer",
				note: null,
				name: null,
				count: 2,
			},
			{
				key: "ski",
				direction: "out",
				category: "saved",
				note: null,
				name: "Ski",
				count: 1,
			},
			{
				key: "snoozed",
				direction: "out",
				category: null,
				note: null,
				name: "X",
				count: 1,
			},
		],
	});
	assert.doesNotThrow(() => knowsResponseSchema.parse(out));
	assert.deepEqual(
		out.lines.map((l) => [l.text, l.evidence, l.effect]),
		[
			[
				"To Kovács Anna: Eating out.",
				"“flatmate, we split dinner” · 3 payments",
				"Counts as eating out in your score.",
			],
			[
				"From Kovács Anna: Paid back to you.",
				"1 payment",
				"Shown as money in. It never moves your score.",
			],
			[
				"To Someone you pay: Not spending.",
				"2 payments",
				"Left out of your score.",
			],
			["To Ski: Saved / invested.", "1 payment", "Left out of your score."],
		],
	);
	assert.deepEqual(out.lines[0]?.remove, {
		type: "person",
		key: "kovacsanna",
		direction: "out",
	});
});

test("a loader that throws before returning a promise is isolated, and the warning keeps the cause", async (t) => {
	const warn = t.mock.method(console, "warn", () => {});
	const cause = new Error("sync boom");
	const out = await knowsFor("u1", {
		habits: () => {
			throw cause;
		},
		patterns: async () => [p(ID[1], "fine")],
		answers: async () => [],
		pauses: async () => [],
		summary: async () => null,
		people: async () => [],
		budget: async () => null,
		commitments: async () => [],
		groups: async () => [],
		pairs: async () => [],
		days: async () => null,
	});
	assert.deepEqual(
		out.lines.map((l) => l.id),
		[`pattern:${ID[1]}`],
	);
	assert.deepEqual(warn.mock.calls[0]?.arguments, [
		"[knows] habits not read",
		cause,
	]);
});

test("a stored habit longer than the schema allows is cut, so the profile still parses", () => {
	const out = buildKnows({
		...EMPTY,
		habits: [
			{
				id: ID[1],
				kind: "weekday",
				text: "t".repeat(500),
				evidence: "e".repeat(500),
				answer: null,
			},
		],
	});
	const [asked] = knowsResponseSchema.parse(out).asking;
	assert.equal(asked?.text.length, NOTICED_HABIT_LIMITS.textChars);
	assert.equal(asked?.evidence.length, NOTICED_HABIT_LIMITS.evidenceChars);
});

test("all-zero weekdays and no top category leave only the month", () => {
	const zero = { mon: 0, tue: 0, wed: 0, thu: 0, fri: 0, sat: 0, sun: 0 };
	assert.deepEqual(
		lines({
			summary: summary({ usualPerWeekday: zero, topCategories: [] }),
		}).map((l) => l.id),
		["usual:month"],
	);
});

test("a trip and a confirmed split each read as a line", () => {
	const out = buildKnows({
		...EMPTY,
		groups: [
			{
				id: ID[1],
				name: "Ski trip",
				count: 5,
				total: { amount: "86000.00", currency: "HUF" },
			},
		],
		pairs: [{ shop: "Uber", with: "Kovács Anna", count: 2 }],
	});
	assert.doesNotThrow(() => knowsResponseSchema.parse(out));
	assert.deepEqual(out.lines, [
		{
			id: `group:${ID[1]}`,
			kind: "group",
			text: "Ski trip: 86 000 Ft across 5 payments.",
			evidence: null,
			source: "You named it.",
			effect: "Ask Moosa can add it up.",
			remove: null,
			link: "group",
		},
		{
			id: "split:0",
			kind: "split",
			text: "Uber with Kovács Anna: you count your part.",
			evidence: "2 times",
			source: "You confirmed it.",
			effect: "Moosa offers it first next time.",
			remove: null,
			link: null,
		},
	]);
	assert.deepEqual(
		lines({
			groups: [{ id: ID[2], name: "Party", count: 1, total: null }],
			pairs: [{ shop: "Wolt", with: null, count: 1 }],
		}).map((l) => [l.text, l.evidence]),
		[
			["Party: 1 payment.", null],
			["Wolt with a friend: you count your part.", "1 time"],
		],
	);
});
