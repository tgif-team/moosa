// AI goal matching and AI exception days (#65), with a fake model and an
// in-memory decision store. No database, no Mistral key.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Goal, PrivacySettings, Transaction } from "@moosa/shared";
import {
	type AiAsk,
	type AiDecisionStore,
	aiDecisions,
	type StoredEventKind,
	type StoredGoalDecision,
	storedDecisions,
} from "../../src/lib/review/ai-decide";
import {
	goalCandidates,
	goalMatchPrompt,
	isCandidate,
	merchantLabel,
} from "../../src/lib/review/goal-ai";
import {
	buildWindow,
	type RawEvent,
	type RawTransaction,
	type RawWindow,
	type ReviewWindow,
	scoreInputFor,
} from "../../src/lib/review/load";
import { goalPhrases } from "../../src/lib/score/match";

const ME = "user-1";
let n = 0;
const uuid = (prefix = "8000") =>
	`00000000-0000-4000-${prefix}-${String(++n).padStart(12, "0")}`;

const tx = (
	merchantName: string,
	category: string | null,
	occurredAt = "2026-12-03T12:00:00Z",
	merchantRaw = merchantName.toUpperCase(),
): RawTransaction => ({
	id: uuid(),
	amount: "2500",
	currency: "HUF",
	merchantRaw,
	merchantName,
	category,
	occurredAt: new Date(occurredAt),
	source: "seed",
	locationType: null,
});

const asTx = (r: RawTransaction): Transaction => ({
	id: r.id,
	money: { amount: r.amount, currency: r.currency },
	merchantRaw: r.merchantRaw,
	merchantName: r.merchantName,
	category: r.category,
	occurredAt: r.occurredAt.toISOString(),
	source: r.source,
});

const junk: Goal = {
	id: "00000000-0000-4000-9000-000000000001",
	type: "limit",
	originalWords: "less junk food",
	subject: "junk food",
	cap: { amount: "8000", currency: "HUF" },
	period: "week",
};
const snacks: Goal = {
	id: "00000000-0000-4000-9000-000000000002",
	type: "swap",
	originalWords: "sugary snacks after class",
	situation: "after class",
	avoid: "sugary snacks",
	prefer: "fruit",
};

const ON: PrivacySettings = {
	aiUsesPurchaseDetails: true,
	aiUsesCalendar: true,
};
const OFF: PrivacySettings = {
	aiUsesPurchaseDetails: false,
	aiUsesCalendar: false,
};

function memoryStore() {
	const goals: StoredGoalDecision[] = [];
	const kinds: StoredEventKind[] = [];
	const live = new Set<string>();
	const store: AiDecisionStore = {
		goalDecisions: async () => [...goals],
		saveGoalDecisions: async (_u, rows) => {
			for (const r of rows)
				if (
					!goals.some(
						(g) =>
							g.transactionId === r.transactionId &&
							g.goalId === r.goalId &&
							g.wordsHash === r.wordsHash,
					)
				)
					goals.push(r);
		},
		eventKinds: async () => [...kinds],
		saveEventKinds: async (_u, rows) => {
			kinds.push(...rows);
			for (let i = kinds.length - 1; i >= 0; i--)
				if (!live.has(kinds[i]?.eventId as string)) kinds.splice(i, 1);
		},
	};
	return { store, goals, kinds, live };
}

/** A fake model: records what it was sent and answers with `reply(input)`. */
function fakeAsk(reply: (input: Record<string, unknown>) => unknown) {
	const sent: { task: string; input: Record<string, unknown> }[] = [];
	const ask: AiAsk = async <T>(opts: {
		task: string;
		input: Record<string, unknown>;
	}) => {
		sent.push({ task: opts.task, input: opts.input });
		return reply(opts.input) as T;
	};
	return { ask, sent };
}

type PromptPurchase = {
	ref: string;
	merchant: string;
	category: string | null;
	goals: string[];
};

/** Counts every asked pair; a swap counts as "avoid". */
const countsAll = (input: Record<string, unknown>) =>
	input.purchases
		? {
				decisions: (input.purchases as PromptPurchase[]).flatMap((p) =>
					p.goals.map((g) => ({
						purchase: p.ref,
						goal: g,
						counts: true,
						side: "avoid",
					})),
				),
			}
		: { events: [] };

const windowOf = (
	transactions: RawTransaction[],
	goals: Goal[],
	events: RawEvent[] = [],
): ReviewWindow =>
	buildWindow(
		{ transactions, events, workouts: [], goals, reflections: [] } as RawWindow,
		"2026-12-03",
		"2026-12-03",
	);

const decide = async (
	w: ReviewWindow,
	settings: PrivacySettings,
	store: AiDecisionStore,
	ask: AiAsk,
): Promise<ReviewWindow> => ({
	...w,
	...(await aiDecisions(ME, w, settings, { store, ask })),
});

test("candidate filter: clear rule matches and far categories stay with the rules", () => {
	const phrases = goalPhrases([junk, snacks]);
	const is = (r: RawTransaction, g: Goal) => isCandidate(asTx(r), g, phrases);
	// Strong rule matches (brand, category) are clear.
	assert.equal(is(tx("Burger King", "restaurant"), junk), false);
	assert.equal(is(tx("Corner place", "fast_food"), junk), false);
	// A neighbouring category the rules missed: unclear.
	assert.equal(is(tx("Wolt", "delivery"), junk), true);
	// No known category: unclear.
	assert.equal(is(tx("Hell Energy shop", null), junk), true);
	assert.equal(is(tx("Hell Energy shop", "other"), junk), true);
	// A clearly different category: clear no.
	assert.equal(is(tx("Lidl", "groceries"), junk), false);
	assert.equal(is(tx("BKV", "transport"), junk), false);
	// Goal words naming no known category ("sugary snacks", "fruit"): unclear.
	assert.equal(is(tx("Lidl", "groceries"), snacks), true);
	// Weak match: only the goal's own word in the merchant name.
	const weak = tx("Snacks & Co", "groceries");
	assert.equal(is(weak, junk), false);
	assert.equal(is(weak, snacks), true);
	// Savings goals are never matched.
	const save: Goal = {
		id: "00000000-0000-4000-9000-000000000003",
		type: "save_toward",
		originalWords: "a trip",
		target: { amount: "100000", currency: "HUF" },
		by: "2027-03-01",
	};
	assert.equal(is(tx("Wolt", "delivery"), save), false);
});

test("candidates skip fixed costs and decided pairs, newest first", () => {
	const a = asTx(tx("Wolt", "delivery", "2026-12-01T12:00:00Z"));
	const b = asTx(tx("Wolt", "delivery", "2026-12-02T12:00:00Z"));
	const c = asTx(tx("Rent", null, "2026-12-02T08:00:00Z"));
	const out = goalCandidates([a, b, c], [junk], {
		fixed: new Set([c.id]),
		decided: new Map([[a.id, new Map()]]),
	});
	assert.deepEqual(
		out.map((x) => x.transaction.id),
		[b.id, a.id],
	);
	const skip = goalCandidates([a, b], [junk], {
		decided: new Map([
			[a.id, new Map([[junk.id, { counts: false, side: null }]])],
		]),
	});
	assert.deepEqual(
		skip.map((x) => x.transaction.id),
		[b.id],
	);
});

test("what goes to the AI: goal words, merchant and category only", () => {
	const t = asTx(
		tx("", null, "2026-12-03T12:00:00Z", "HELL ENERGY 4411 2233 BUDAPEST"),
	);
	assert.equal(merchantLabel(t), "HELL ENERGY BUDAPEST");
	const prompt = goalMatchPrompt(
		[{ transaction: t, goalIds: [junk.id] }],
		[junk, snacks],
	);
	assert.deepEqual(prompt.input, {
		goals: [
			{
				ref: "g1",
				type: "limit",
				words: "less junk food",
				limits: "junk food",
			},
		],
		purchases: [
			{
				ref: "p1",
				merchant: "HELL ENERGY BUDAPEST",
				category: null,
				goals: ["g1"],
			},
		],
	});
	const sent = JSON.stringify(prompt.input);
	assert.ok(!sent.includes(t.id) && !sent.includes("2500"));
});

test("AI goal matches are stored and reused: no call on the second load", async () => {
	const hell = tx("Hell Energy shop", null);
	const lidl = tx("Lidl", "groceries");
	const mem = memoryStore();
	const fake = fakeAsk(countsAll);
	const w = windowOf([hell, lidl], [junk]);

	const first = await decide(w, ON, mem.store, fake.ask);
	assert.equal(fake.sent.length, 1);
	const firstInput = scoreInputFor(first, "2026-12-03");
	assert.deepEqual(firstInput.goalMatches, { [hell.id]: [junk.id] });
	assert.equal(mem.goals.length, 1);

	// The model would now say "no", but it is not asked: the stored answer holds.
	const second = await decide(
		w,
		ON,
		mem.store,
		fakeAsk(() => ({ decisions: [] })).ask,
	);
	assert.deepEqual(
		scoreInputFor(second, "2026-12-03").goalMatches,
		firstInput.goalMatches,
	);
	assert.equal(fake.sent.length, 1);
});

test("editing the goal's words decides again", async () => {
	const hell = tx("Hell Energy shop", null);
	const mem = memoryStore();
	const fake = fakeAsk(countsAll);
	await decide(windowOf([hell], [junk]), ON, mem.store, fake.ask);
	assert.equal(fake.sent.length, 1);
	const edited: Goal = {
		...junk,
		originalWords: "less energy drinks",
		subject: "energy drinks",
	};
	const no = fakeAsk((input) => ({
		decisions: (input.purchases as PromptPurchase[]).map((p) => ({
			purchase: p.ref,
			goal: "g1",
			counts: false,
			side: "none",
		})),
	}));
	const again = await decide(windowOf([hell], [edited]), ON, mem.store, no.ask);
	assert.equal(no.sent.length, 1);
	assert.deepEqual(scoreInputFor(again, "2026-12-03").goalMatches, {
		[hell.id]: [],
	});
	assert.equal(mem.goals.length, 2, "one row per goal wording");
});

test("switch off: no AI call, rules only, stored decisions ignored", async () => {
	const hell = tx("Hell Energy shop", null);
	const mem = memoryStore();
	await decide(windowOf([hell], [junk]), ON, mem.store, fakeAsk(countsAll).ask);
	const fake = fakeAsk(countsAll);
	const off = await decide(windowOf([hell], [junk]), OFF, mem.store, fake.ask);
	assert.equal(fake.sent.length, 0);
	assert.equal(off.goalDecisions, undefined);
	assert.equal(scoreInputFor(off, "2026-12-03").goalMatches, undefined);
});

test("no model answer (no key, timeout): rules, nothing stored", async () => {
	const mem = memoryStore();
	const w = await decide(
		windowOf([tx("Hell Energy shop", null)], [junk]),
		ON,
		mem.store,
		async () => null,
	);
	assert.equal(scoreInputFor(w, "2026-12-03").goalMatches, undefined);
	assert.equal(mem.goals.length, 0);
});

test("invalid AI output falls back to the rules for that purchase and asks again", async () => {
	const hell = tx("Hell Energy shop", null, "2026-12-03T10:00:00Z");
	const wolt = tx("Wolt", "delivery", "2026-12-03T11:00:00Z");
	const mem = memoryStore();
	const w = windowOf([hell, wolt], [junk, snacks]);
	for (const bad of [
		{ nope: true },
		{
			decisions: [{ purchase: "p1", goal: "g1", counts: "yes", side: "none" }],
		},
	]) {
		const out = await decide(w, ON, mem.store, fakeAsk(() => bad).ask);
		assert.equal(scoreInputFor(out, "2026-12-03").goalMatches, undefined);
	}
	assert.equal(mem.goals.length, 0);

	// p1 (Wolt, newest) answers only one of its two goals, and a swap "counts"
	// without a side; p2 (Hell) is answered in full.
	const partial = fakeAsk((input) => {
		const ps = input.purchases as PromptPurchase[];
		const [p1, p2] = ps;
		assert.ok(p1 && p2);
		return {
			decisions: [
				{ purchase: p1.ref, goal: "g1", counts: true, side: "none" },
				...p2.goals.map((g) => ({
					purchase: p2.ref,
					goal: g,
					counts: g === "g1",
					side: "none",
				})),
				{ purchase: "p9", goal: "g1", counts: true, side: "none" },
			],
		};
	});
	const out = await decide(w, ON, mem.store, partial.ask);
	assert.deepEqual(scoreInputFor(out, "2026-12-03").goalMatches, {
		[hell.id]: [junk.id],
	});
	assert.ok(mem.goals.every((g) => g.transactionId === hell.id));

	// Wolt is still undecided, so it is asked again.
	const next = fakeAsk(countsAll);
	await decide(w, ON, mem.store, next.ask);
	assert.equal(next.sent.length, 1);
	const asked = next.sent[0]?.input.purchases as PromptPurchase[];
	assert.deepEqual(
		asked.map((p) => p.merchant),
		["Wolt"],
	);
});

test("a listed purchase keeps the rules' answer for goals the AI did not decide", async () => {
	const delivery: Goal = {
		id: "00000000-0000-4000-9000-000000000004",
		type: "limit",
		originalWords: "less delivery",
		subject: "delivery",
		cap: { amount: "10000", currency: "HUF" },
		period: "week",
	};
	const wolt = tx("Wolt", "delivery");
	const w = await decide(
		windowOf([wolt], [junk, delivery]),
		ON,
		memoryStore().store,
		fakeAsk(countsAll).ask,
	);
	assert.deepEqual(scoreInputFor(w, "2026-12-03").goalMatches, {
		[wolt.id]: [junk.id, delivery.id],
	});
});

const event = (
	title: string,
	startsAt: string,
	kind: RawEvent["kind"] = "class",
): RawEvent => ({
	id: uuid("7000"),
	title,
	startsAt: new Date(startsAt),
	endsAt: new Date(new Date(startsAt).getTime() + 3 * 3_600_000),
	kind,
});

/** Calls "Anna's 21st" a birthday, everything else none. */
const birthdayModel = () =>
	fakeAsk((input) => ({
		events: (input.titles as { ref: string; title: string }[]).map((t) => ({
			ref: t.ref,
			kind: t.title.includes("21st") ? "birthday" : "none",
		})),
	}));

test('AI on: "Anna\'s 21st" makes the day a birthday exception, decided once', async () => {
	const anna = event("Anna's 21st", "2026-12-03T17:00:00Z");
	const stats = event("Statistics", "2026-12-02T08:00:00Z");
	const statsAgain = event("Statistics", "2026-12-03T08:00:00Z");
	const due = event("Essay due", "2026-12-02T22:00:00Z", "deadline");
	const kata = event("Kata birthday", "2026-12-01T18:00:00Z");
	const mem = memoryStore();
	for (const e of [anna, stats, statsAgain, due, kata])
		mem.live.add(e.id as string);
	const model = birthdayModel();
	const w = windowOf([], [], [anna, stats, statsAgain, due, kata]);

	const on = await decide(w, ON, mem.store, model.ask);
	assert.equal(model.sent.length, 1);
	// Only distinct titles the keywords miss, no deadlines, no times.
	assert.deepEqual(model.sent[0]?.input, {
		titles: [
			{ ref: "e1", title: "Statistics" },
			{ ref: "e2", title: "Anna's 21st" },
		],
	});
	assert.deepEqual(scoreInputFor(on, "2026-12-03").exceptionDays, [
		{ date: "2026-12-01", label: "birthday" },
		{ date: "2026-12-03", label: "birthday" },
	]);
	// Stored: kind and title hash per event, never the title.
	assert.equal(mem.kinds.length, 3);
	assert.ok(!JSON.stringify(mem.kinds).includes("Anna"));

	// Second load: no call, same days.
	const again = birthdayModel();
	const second = await decide(w, ON, mem.store, again.ask);
	assert.equal(again.sent.length, 0);
	assert.deepEqual(
		scoreInputFor(second, "2026-12-03").exceptionDays,
		scoreInputFor(on, "2026-12-03").exceptionDays,
	);

	// A calendar link refresh gives the same event a new id: reused by title.
	const refreshed = { ...anna, id: uuid("7000") };
	mem.live.delete(anna.id as string);
	mem.live.add(refreshed.id as string);
	const third = birthdayModel();
	const after = await decide(
		windowOf([], [], [refreshed, stats, statsAgain, due, kata]),
		ON,
		mem.store,
		third.ask,
	);
	assert.equal(third.sent.length, 0);
	assert.deepEqual(after.eventKinds?.get(refreshed.id as string), "birthday");
	assert.ok(!mem.kinds.some((k) => k.eventId === anna.id), "old row pruned");
});

test("calendar switch off: keyword list only, no AI call", async () => {
	const anna = event("Anna's 21st", "2026-12-03T17:00:00Z");
	const kata = event("Kata birthday", "2026-12-01T18:00:00Z");
	const model = birthdayModel();
	const w = await decide(
		windowOf([], [], [anna, kata]),
		{ aiUsesPurchaseDetails: true, aiUsesCalendar: false },
		memoryStore().store,
		model.ask,
	);
	assert.equal(model.sent.length, 0);
	assert.deepEqual(scoreInputFor(w, "2026-12-03").exceptionDays, [
		{ date: "2026-12-01", label: "birthday" },
	]);
});

test("an invalid exception answer leaves the title to the keywords and asks again", async () => {
	const anna = event("Anna's 21st", "2026-12-03T17:00:00Z");
	const mem = memoryStore();
	mem.live.add(anna.id as string);
	const w = windowOf([], [], [anna]);
	for (const bad of [
		{ events: [{ ref: "e1", kind: "picnic" }] },
		{
			events: [
				{ ref: "e1", kind: "birthday" },
				{ ref: "e1", kind: "none" },
			],
		},
	]) {
		const out = await decide(w, ON, mem.store, fakeAsk(() => bad).ask);
		assert.deepEqual(scoreInputFor(out, "2026-12-03").exceptionDays, []);
	}
	assert.equal(mem.kinds.length, 0);
	const model = birthdayModel();
	await decide(w, ON, mem.store, model.ask);
	assert.equal(model.sent.length, 1);
});

test("stored decisions only (#102): asks nothing, writes nothing, and matches a full load once decided", async () => {
	const hell = tx("Hell Energy shop", null);
	const lidl = tx("Lidl", "groceries");
	const anna = event("Anna's 21st", "2026-12-03T17:00:00Z");
	const mem = memoryStore();
	mem.live.add(anna.id as string);
	const w = windowOf([hell, lidl], [junk], [anna]);
	const writes = { goals: 0, kinds: 0 };
	const readOnly: AiDecisionStore = {
		...mem.store,
		saveGoalDecisions: async () => {
			writes.goals++;
		},
		saveEventKinds: async () => {
			writes.kinds++;
		},
	};

	// Nothing stored yet: the rules decide, as a full load with no answer would.
	const before = { ...w, ...(await storedDecisions(ME, w, ON, readOnly)) };
	assert.equal(scoreInputFor(before, "2026-12-03").goalMatches, undefined);
	assert.deepEqual(scoreInputFor(before, "2026-12-03").exceptionDays, []);

	// A full load decides and stores; stored-only then gives the same input.
	const model: AiAsk = async <T>(opts: {
		task: string;
		input: Record<string, unknown>;
	}) =>
		(opts.input.titles
			? {
					events: (opts.input.titles as { ref: string }[]).map((t) => ({
						ref: t.ref,
						kind: "birthday",
					})),
				}
			: countsAll(opts.input)) as T;
	const full = await decide(w, ON, mem.store, model);
	assert.deepEqual(scoreInputFor(full, "2026-12-03").goalMatches, {
		[hell.id]: [junk.id],
	});
	assert.equal(scoreInputFor(full, "2026-12-03").exceptionDays?.length, 1);
	const stored = { ...w, ...(await storedDecisions(ME, w, ON, readOnly)) };
	assert.deepEqual(
		scoreInputFor(stored, "2026-12-03"),
		scoreInputFor(full, "2026-12-03"),
	);
	assert.deepEqual(writes, { goals: 0, kinds: 0 });

	// The switches still apply: off ignores what is stored.
	assert.deepEqual(await storedDecisions(ME, w, OFF, readOnly), {
		goalDecisions: undefined,
		eventKinds: undefined,
	});
});
