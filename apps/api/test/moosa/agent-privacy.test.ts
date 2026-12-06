import assert from "node:assert/strict";
import { test } from "node:test";
import { MOOSA_SENDER_ID } from "@moosa/shared";
import { shopName } from "../../src/lib/habits/claims";
import { localDay } from "../../src/lib/import/values";
import type { ChatMessage, chatWithTools } from "../../src/lib/llm";
import { maskPeople } from "../../src/lib/money/store";
import { stampOf } from "../../src/lib/moosa/actions";
import { runAgent } from "../../src/lib/moosa/agent";
import type { AskPack, AskRefs } from "../../src/lib/moosa/ask";
import type { ChangeDeps } from "../../src/lib/moosa/change";
import { type LookupDeps, runLookup } from "../../src/lib/moosa/lookup";
import { type PurchaseRow, recentFor } from "../../src/lib/moosa/purchases";
import type { ReportData, ReportRow } from "../../src/lib/moosa/report";
import {
	type MoreDeps,
	moreReadTools,
	moreWriteTools,
} from "../../src/lib/moosa/tools/more";
import { readTools } from "../../src/lib/moosa/tools/read";
import type { ToolCtx } from "../../src/lib/moosa/tools/types";
import { writeTools } from "../../src/lib/moosa/tools/write";

type Opts = Parameters<typeof chatWithTools>[0];
type Round = Awaited<ReturnType<typeof chatWithTools>>;

const today = "2026-12-06";
const at = new Date("2026-12-06T12:00:00.000Z");
const uuid = (n: number) =>
	`00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const ID = {
	wolt: uuid(1),
	gaspar: uuid(2),
	kisbolt: uuid(3),
	nagy: uuid(4),
	in1: uuid(5),
	in2: uuid(6),
};

const row = (
	id: string,
	name: string,
	amount: string,
	category: string | null,
	time: string,
	source: string,
) =>
	({
		id,
		merchantName: name,
		merchantRaw: name,
		amount,
		currency: "HUF",
		category,
		occurredAt: new Date(time),
		fixedCost: false,
		dateOnly: false,
		source,
	}) as PurchaseRow;

const RAW = [
	row(ID.wolt, "Wolt", "3400.00", "delivery", "2026-12-02T12:30:00Z", "card"),
	row(
		ID.gaspar,
		"GASPAR ANNA",
		"6200.00",
		null,
		"2026-12-03T10:00:00Z",
		"bank",
	),
	row(
		ID.kisbolt,
		"KISBOLT 0042",
		"1800.00",
		null,
		"2026-12-04T09:00:00Z",
		"card",
	),
	row(
		ID.nagy,
		"NAGY BELA",
		"140000.00",
		"transfer",
		"2026-12-01T10:00:00Z",
		"bank",
	),
];

const HIDDEN = new Map<string, string | null>();
const masked = () => maskPeople(RAW, HIDDEN);
const inRange = (rows: PurchaseRow[], from: string, to: string) =>
	rows.filter(
		(r) => localDay(r.occurredAt) >= from && localDay(r.occurredAt) <= to,
	);

const reportRows = (): ReportRow[] =>
	RAW.map((r) => {
		const [seen = r] = maskPeople([r], HIDDEN);
		return {
			id: r.id,
			amount: r.amount,
			currency: r.currency,
			shop: seen !== r ? "Bank transfer" : shopName(seen),
			category: r.category,
			occurredAt: r.occurredAt,
			dateOnly: false,
			fixedCost: false,
			said: null,
			label: null,
			pattern: null,
		};
	});

const CALENDAR_FACTS = {
	hoursBooked: 8,
	longDay: true,
	deadline: true,
	special: "trip",
	reasons: ["Booked until 19:00"],
	score: 55,
	feel: "tired",
};

const reportData = async (
	_userId: string,
	from: string,
	to: string,
): Promise<ReportData> => ({
	rows: reportRows().filter((r) => {
		const d = localDay(r.occurredAt);
		return d >= from && d <= to;
	}),
	firstDay: "2026-11-01",
	days: new Map([["2026-12-04", CALENDAR_FACTS]]),
	specialDays: [{ kind: "trip", from: "2026-12-03", to: "2026-12-05" }],
});

const salary = (id: string, time: string) => ({
	id,
	amount: "5000.00",
	currency: "HUF",
	occurredAt: new Date(time),
	payerName: "Szabo Peter",
});
const TWO = [
	salary(ID.in1, "2026-12-01T09:00:00Z"),
	salary(ID.in2, "2026-11-03T09:00:00Z"),
];

const UNDO = {
	type: "payment_set" as const,
	side: "out" as const,
	id: ID.gaspar,
	category: null,
	note: "secret words note",
	group: "Secret trip",
};
const STATE = { category: null, note: UNDO.note, group: UNDO.group };
const THREAD = [
	{
		seq: 13,
		senderId: MOOSA_SENDER_ID,
		time: "2026-12-06T11:58:01.000Z",
		content: JSON.stringify({
			type: "result",
			seq: 12,
			ok: true,
			body: "Done. A purchase is now filed under Rent.",
			action: "payment_set",
			undo: UNDO,
			stamp: stampOf(STATE),
		}),
	},
];

const lookupDeps: Partial<LookupDeps> = {
	purchases: async (_u, from, to) => inRange(masked(), from, to),
	byIds: async (_u, ids) => masked().filter((r) => ids.includes(r.id)),
	moneyIn: async () => TWO,
	day: async () => ({
		score: 55,
		tier: "okay",
		stage: "steady",
		contributors: [
			{
				key: "day_fit",
				value: 0.2,
				reason: "With a long day, spending ran high",
			},
			{ key: "rhythm", value: 0.5, reason: "Close to your usual" },
		],
		goalCheckIns: [],
	}),
	pauses: async () => [
		{
			at: "2026-12-05T20:00:00.000Z",
			site: "shop.example",
			decision: "skipped",
			reason: "too tired to decide",
		},
	],
};

const changeDeps = (moneyIn: typeof TWO): Partial<ChangeDeps> => ({
	purchases: async (_u, from, to) => inRange(masked(), from, to),
	purchasesByIds: async (_u, ids) => masked().filter((r) => ids.includes(r.id)),
	realNames: async () => new Map(RAW.map((r) => [r.id, r.merchantName ?? ""])),
	moneyIn: async () => moneyIn,
	keyCount: async () => 0,
	offers: async () => [],
	groups: async () => [],
	thread: async () => THREAD,
	state: async () => STATE,
	shopLike: async (_u, id) => id !== ID.gaspar && id !== ID.nagy,
});

function ctxOf(question: string, calendar: boolean): ToolCtx {
	const { recent, purchases } = recentFor(masked(), new Map(), today);
	const [gaspar] = [...purchases].find(([, p]) => p.id === ID.gaspar) ?? [];
	return {
		userId: "u1",
		at,
		today,
		lang: "en",
		calendar,
		question,
		history: [],
		pack: {
			now: { spentToday: { amount: "0.00", currency: "HUF" } },
			today: { date: today, weekday: "Sunday" },
			recent,
			goals: [],
			patterns: [],
			viewing: { screen: "purchase", purchase: gaspar },
			told: [{ ref: "t1", words: "dinner with my friend", about: "Wolt" }],
		} as unknown as AskPack,
		refs: {
			purchases,
			goals: new Map(),
			patterns: new Map(),
			told: new Map([
				[
					"t1",
					{
						words: "dinner with my friend",
						purchases: [ID.gaspar, ID.kisbolt],
						moneyIn: [ID.in1, ID.in2],
					},
				],
			]),
		} as AskRefs,
	};
}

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

async function agent(
	question: string,
	calendar: boolean,
	moneyIn: typeof TWO,
	rounds: Round[],
) {
	const calls: ChatMessage[][] = [];
	const chat = (async (opts: Opts) => {
		calls.push(structuredClone(opts.messages));
		const next = rounds.shift();
		if (!next) throw new Error("unexpected chat call");
		return next;
	}) as typeof chatWithTools;
	const ctx = ctxOf(question, calendar);
	const outcome = await runAgent(
		{
			ctx,
			tools: [
				...readTools({
					hidden: async () => HIDDEN,
					purchases: async (_u, from, to) => inRange(RAW, from, to),
					reportData,
					lookup: (u, ask, when, refs) =>
						runLookup(u, ask, when, refs, lookupDeps),
				}),
				...writeTools(changeDeps(moneyIn)),
			],
			context: { today, recent: ctx.pack.recent },
		},
		{ chat },
	);
	return { outcome, calls };
}

const everything = (calls: ChatMessage[][]) =>
	calls.flat().filter((m) => m.role !== "user");

const PRIVATE = [
	/gaspar/i,
	/\banna\b/i,
	/kisbolt/i,
	/\bnagy\b/i,
	/\bbela\b/i,
	/dentist/i,
	/kovacs/i,
	/szabo/i,
	/peter/i,
	/5[\s  ]?000/,
	/secret words note/,
	/secret trip/,
	...Object.values(ID).map((id) => new RegExp(id)),
];

function assertClean(text: string) {
	for (const p of PRIVATE) assert.ok(!p.test(text), `${p} in ${text}`);
	assert.ok(!text.includes(JSON.stringify(UNDO)), "undo JSON sent");
}

const READS = (ref: string): Round["toolCalls"] => [
	call("spending", { from: "2026-12-01", to: "2026-12-06" }),
	call("spending", {
		from: "2026-12-01",
		to: "2026-12-06",
		category: "delivery",
	}),
	call("purchases", { from: "2026-12-01", to: "2026-12-06" }),
	call("purchases", {
		from: "2026-12-01",
		to: "2026-12-06",
		uncategorised: true,
	}),
	call("purchases", {
		from: "2026-12-01",
		to: "2026-12-06",
		category: "transfer",
	}),
	call("day", { date: "2026-12-04" }),
	call("pauses"),
	call("told", { query: "dinner" }),
	call("categorise", { purchase: ref, category: "groceries" }),
	call("undo_last"),
];

const CLEAN = "Change this one to groceries";

for (const calendar of [true, false]) {
	test(`nothing private reaches the model, calendar ${calendar ? "on" : "off"}`, async () => {
		const ctx = ctxOf(CLEAN, calendar);
		const ref = ctx.pack.viewing?.purchase as string;
		const { outcome, calls } = await agent(CLEAN, calendar, TWO, [
			round(...READS(ref)),
			round(call("money_in_set", { category: "salary" })),
			round(call("reply", { body: "That is the picture.", suggestions: [] })),
		]);
		assert.equal(outcome.by, "model", JSON.stringify(outcome));
		assert.ok(outcome.by === "model");
		assert.equal(outcome.cards.length, 2);
		assert.deepEqual(outcome.tools, [
			"spending",
			"spending",
			"purchases",
			"purchases",
			"purchases",
			"day",
			"pauses",
			"told",
			"categorise",
			"undo_last",
			"money_in_set",
		]);
		const text = JSON.stringify(everything(calls));
		assertClean(text);
		assert.ok(text.includes("Wolt"));
		assert.ok(text.includes("Bank transfer") || text.includes("a friend"));
		assert.ok(text.includes("Close to your usual"));
		for (const word of [
			"hoursBooked",
			"longDay",
			"deadlineNear",
			"scoreReasons",
			"Booked until",
			"specialDays",
		])
			assert.equal(
				text.includes(word),
				calendar,
				`${word} calendar ${calendar}`,
			);
		if (!calendar) {
			assert.ok(!text.includes("long day"));
			assert.ok(!text.includes('"special"'));
		}
	});
}

test("a money in card and its picker keep the amount and the payer away from the model", async () => {
	const question = "That 5 000 was my salary";
	const one = await agent(question, true, TWO.slice(0, 1), [
		round(call("money_in_set", { category: "salary" })),
		round(call("reply", { body: "Tap the card to save it.", suggestions: [] })),
	]);
	assert.ok(one.outcome.by === "model", JSON.stringify(one.outcome));
	assert.equal(one.outcome.cards.length, 1);
	assertClean(JSON.stringify(everything(one.calls)));

	const two = await agent(question, true, TWO, [
		round(call("money_in_set", { category: "salary" })),
	]);
	assert.ok(two.outcome.by === "code", JSON.stringify(two.outcome));
	assert.ok(two.outcome.body.includes("5 000"));
	assert.equal(two.calls.length, 1);
	assertClean(JSON.stringify(everything(two.calls)));
});

const TRIP_ID = "99999999-9999-4999-8999-999999999999";
const tripSummary = {
	id: TRIP_ID,
	title: "Skiing with Szabo Peter",
	kind: "ski",
	from: "2027-02-14",
	to: "2027-02-16",
	days: 3,
	nights: 2,
	currency: "HUF",
	phase: "ahead",
	daysAway: 70,
	forecast: 86000,
	spent: 0,
	bucket: null,
};
const moreDeps = {
	steps: async () => [],
	balance: async () => ({
		balance: { amount: "184200", currency: "HUF" },
		from: "the bank",
		asOf: today,
	}),
	safe: async () => null,
	plan: async () => ({
		date: "2026-12-08",
		when: "ahead",
		set: false,
		items: [
			{
				id: "event:1",
				eventId: "1",
				title: "Lunch with Kovacs Bela",
				startMin: 720,
				endMin: 780,
				source: "calendar",
				expected: { amount: "4000", currency: "HUF" },
				yours: false,
				goalIds: [],
				actual: null,
			},
		],
		rest: { amount: "3000", currency: "HUF" },
		expected: { amount: "7000", currency: "HUF" },
		room: null,
		goals: [],
		suggestion: null,
		intentions: [],
		spent: null,
		conclusion: null,
		told: [{ id: TRIP_ID, words: "secret words note" }],
	}),
	trips: async () => [tripSummary],
	trip: async () => ({
		...tripSummary,
		lines: [],
		month: null,
		bucketOffer: { perDay: 1300 },
		purchases: [{ id: ID.gaspar, title: "GASPAR ANNA", amount: 5000 }],
		asks: [],
		actual: null,
		learned: null,
	}),
	people: async () => ["GASPAR ANNA", "Kovacs Bela", "Szabo Peter"],
} as unknown as MoreDeps;

for (const calendar of [true, false]) {
	test(`the calendar, plan, balance and trip tools send no person's name, calendar ${calendar ? "on" : "off"}`, async () => {
		const calls: ChatMessage[][] = [];
		const rounds = [
			round(
				call("calendar", { from: "2026-12-07", to: "2026-12-13" }),
				call("day_plan", { date: "2026-12-08" }),
				call("balance"),
				call("steps"),
				call("trips"),
				call("trips", { trip: "skiing" }),
			),
			round(call("start_bucket", { trip: "skiing" })),
			round(call("reply", { body: "That is the picture.", suggestions: [] })),
		];
		const chat = (async (opts: Opts) => {
			calls.push(structuredClone(opts.messages));
			const next = rounds.shift();
			if (!next) throw new Error("unexpected chat call");
			return next;
		}) as typeof chatWithTools;
		const ctx = ctxOf(CLEAN, calendar);
		const outcome = await runAgent(
			{
				ctx,
				tools: [
					...readTools({
						events: async () => [
							{
								kind: "class",
								title: "Dentist with Gaspar Anna",
								startsAt: new Date("2026-12-08T09:00:00Z"),
								endsAt: new Date("2026-12-08T10:00:00Z"),
							},
						],
						people: async () => ["GASPAR ANNA"],
					}),
					...moreReadTools(moreDeps),
					...moreWriteTools(moreDeps),
				],
				context: { today },
			},
			{ chat },
		);
		assert.equal(outcome.by, "model", JSON.stringify(outcome));
		assert.equal(outcome.cards.length, 1);
		const text = JSON.stringify(everything(calls));
		for (const p of [
			/gaspar/i,
			/\banna\b/i,
			/kovacs/i,
			/\bbela\b/i,
			/szabo/i,
			/peter/i,
			/secret words note/,
		])
			assert.ok(!p.test(text), `${p} in ${text}`);
		assert.equal(/with someone/.test(text), true);
		assert.equal(text.includes("Lunch with someone"), calendar);
		assert.equal(/Dentist|someone at/.test(text), calendar);
	});
}
