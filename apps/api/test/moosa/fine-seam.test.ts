// #197: one "Fine for me" card across the seam: runAction saves the verdict,
// then Knows shows it and the score reads it as a treat. Pure inputs, no DB.
import assert from "node:assert/strict";
import { test } from "node:test";
import { categoryWords, type MoosaProposal } from "@moosa/shared";
import { buildKnows } from "../../src/lib/knows";
import { runAction } from "../../src/lib/moosa/confirm";
import type { FinePattern } from "../../src/lib/review/fine";
import {
	buildWindow,
	type RawWindow,
	scoreInputFor,
} from "../../src/lib/review/load";

const D = "2026-11-30";
const PURCHASE = "00000000-0000-4000-8000-000000000001";
const PATTERN_ID = "99999999-9999-4999-8999-999999999999";

const situation = {
	kind: "deadline",
	weekday: null,
	timeOfDay: null,
	label: "days before a deadline",
} as const;

type Row = {
	id: string;
	key: string;
	active: boolean;
	verdict: "none" | "fine";
	category: string;
	matched: number;
	of: number;
};

const raw = (finePatterns: FinePattern[]): RawWindow => ({
	transactions: [
		{
			id: PURCHASE,
			amount: "5000",
			currency: "HUF",
			merchantRaw: "WOLT",
			merchantName: "Wolt",
			category: "delivery",
			occurredAt: new Date(`${D}T20:00:00Z`),
			source: "seed",
			locationType: null,
		},
	],
	events: [
		{
			id: "00000000-0000-4000-8000-000000000002",
			kind: "deadline",
			title: "Essay due",
			startsAt: new Date("2026-12-01T10:00:00Z"),
			endsAt: new Date("2026-12-01T11:00:00Z"),
		},
	],
	workouts: [],
	goals: [],
	reflections: [],
	finePatterns,
});

const card: MoosaProposal = {
	type: "proposal",
	asked: 7,
	body: "Fine for you?",
	title: "Delivery before deadlines",
	detail: "Fine for me",
	confirm: "Yes",
	action: { type: "pattern_answer", patternId: PATTERN_ID, verdict: "fine" },
};

test("a fine card reaches Knows and the score input", async () => {
	const rows: Row[] = [
		{
			id: PATTERN_ID,
			key: "deadline:delivery",
			active: true,
			verdict: "none",
			category: "delivery",
			matched: 4,
			of: 5,
		},
	];
	const finePatterns = (): FinePattern[] =>
		rows
			.filter((r) => r.verdict === "fine")
			.map((r) => ({ key: r.key, category: r.category, situation }));
	const knows = () =>
		buildKnows({
			habits: [],
			patterns: rows.map((r) => ({ ...r, label: situation.label })),
			answers: [],
			pauses: [],
			summary: null,
			people: [],
			groups: [],
			pairs: [],
		});
	const input = () => scoreInputFor(buildWindow(raw(finePatterns()), D, D), D);

	// Before the card: nothing known, the purchase has no kind.
	assert.equal(knows().lines.length, 0);
	assert.equal(input().purchaseContext?.[PURCHASE], undefined);

	const out = await runAction("u1", card, {
		patterns: async () => rows,
		verdict: async (_u, id, v) => {
			const row = rows.find((r) => r.id === id);
			if (!row || v !== "fine") return null;
			row.verdict = "fine";
			return {
				draft: null,
				what: `${categoryWords(row.category)} on ${situation.label}`,
			};
		},
	});
	assert.equal(out.ok, true);
	assert.match(
		out.body,
		/^Got it\. I won't bring up .+ on days before a deadline again\./,
	);

	const line = knows().lines.find((l) => l.id === `pattern:${PATTERN_ID}`);
	assert.ok(line);
	assert.match(line.text, /is fine for you\.$/);
	assert.match(line.effect ?? "", /treat on purpose/);

	const scored = input();
	assert.equal(scored.purchaseContext?.[PURCHASE], "treat");
	assert.equal(scored.fineLabels?.[PURCHASE], situation.label);
});
