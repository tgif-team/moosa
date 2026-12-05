// Purchase context (#65) in the review: "for now", what to ask about, the
// fingerprint, the insight input, the 2-day window and the note classifier.
// Pure: no database, the model is faked.
import assert from "node:assert/strict";
import { test } from "node:test";
import { buildPersona } from "@moosa/db";
import type { PurchaseContextKind } from "@moosa/shared";
import {
	CONTEXT_CLOSED_MESSAGE,
	contextOpen,
	makeNoteClassifier,
	NOTE_KIND_TASK,
	type NoteClassifyInput,
} from "../../src/lib/purchase-context/rules";
import { INSIGHT_TASK, insightInput } from "../../src/lib/review/insight";
import {
	buildWindow,
	type RawWindow,
	scoreInputFor,
} from "../../src/lib/review/load";
import { fingerprint } from "../../src/lib/review/service";
import { dayKinds, settleState } from "../../src/lib/review/settle";
import { computeDailyReview } from "../../src/lib/score/index";

const D = "2026-12-03";
const goalId = "00000000-0000-4000-9000-00000000000b";

function personaRaw(
	contexts: { transactionId: string; kind: PurchaseContextKind | null }[] = [],
): RawWindow {
	const persona = buildPersona(new Date("2026-12-04T09:00:00Z"));
	return {
		transactions: persona.transactions.map((t) => ({
			id: t.id,
			amount: t.money.amount,
			currency: t.money.currency,
			merchantRaw: t.merchantRaw,
			merchantName: t.merchantName,
			category: t.category,
			occurredAt: new Date(t.occurredAt),
			source: t.source,
			locationType: t.locationType,
		})),
		events: persona.calendarEvents.map((e) => ({
			...e,
			startsAt: new Date(e.startsAt),
			endsAt: new Date(e.endsAt),
		})),
		workouts: persona.workouts.map((x) => ({
			startedAt: new Date(x.startedAt),
		})),
		goals: [{ ...persona.goal, id: goalId }],
		reflections: [],
		purchaseContexts: contexts,
	};
}

const at = (iso: string) => new Date(iso);
const reviewOf = (raw: RawWindow) => {
	const w = buildWindow(raw, D, D);
	const input = scoreInputFor(w, D);
	return { w, input, review: computeDailyReview(input) };
};

test("yesterday is 'for now' while a costly purchase is unanswered, until the day after it has passed", () => {
	const { w, input, review } = reviewOf(personaRaw());
	assert.notEqual(review.score, null);
	const sameDay = settleState(w, input, review, at("2026-12-03T20:00:00Z"));
	const nextDay = settleState(w, input, review, at("2026-12-04T22:30:00Z")); // 23:30 local
	const after = settleState(w, input, review, at("2026-12-04T23:30:00Z")); // 00:30 on 5 Dec
	assert.ok(
		nextDay.askAbout.length > 0,
		"the persona's day has a costly purchase",
	);
	assert.equal(nextDay.provisional, true);
	assert.deepEqual(sameDay, nextDay);
	assert.deepEqual(after, { provisional: false, askAbout: [] });
});

test("answering settles the day: kinds and note-only answers both count as answered", () => {
	const { w, input, review } = reviewOf(personaRaw());
	const now = at("2026-12-04T09:00:00Z");
	const asked = settleState(w, input, review, now).askAbout;
	const answers = asked.map((a, n) => ({
		transactionId: a.transactionId,
		kind: n === 0 ? null : ("rough_day" as const),
	}));
	const after = reviewOf(personaRaw(answers));
	assert.deepEqual(settleState(after.w, after.input, after.review, now), {
		provisional: false,
		askAbout: [],
	});
	const partly = reviewOf(personaRaw(answers.slice(0, 1)));
	const left = settleState(partly.w, partly.input, partly.review, now);
	assert.deepEqual(
		left.askAbout.map((a) => a.transactionId),
		asked.slice(1).map((a) => a.transactionId),
	);
});

test("an answer with a kind changes the fingerprint, so the cached review is recomputed", () => {
	const plain = reviewOf(personaRaw());
	const id = settleState(
		plain.w,
		plain.input,
		plain.review,
		at("2026-12-04T09:00:00Z"),
	).askAbout[0].transactionId;
	const planned = reviewOf(
		personaRaw([{ transactionId: id, kind: "planned" }]),
	);
	const noteOnly = reviewOf(personaRaw([{ transactionId: id, kind: null }]));
	assert.notEqual(fingerprint(planned.input), fingerprint(plain.input));
	assert.ok((planned.review.score ?? 0) > (plain.review.score ?? 0));
	// A note alone moves no points, so the cached review stays valid.
	assert.equal(fingerprint(noteOnly.input), fingerprint(plain.input));
	assert.deepEqual(noteOnly.review, plain.review);
	// The same answer on a range window gives the same input.
	const range = scoreInputFor(
		buildWindow(
			personaRaw([{ transactionId: id, kind: "planned" }]),
			"2026-11-28",
			D,
		),
		D,
	);
	assert.deepEqual(range, planned.input);
});

test("the insight gets the day's kinds, never the note, and the prompt says how to use them", () => {
	const plain = reviewOf(personaRaw());
	const id = settleState(
		plain.w,
		plain.input,
		plain.review,
		at("2026-12-04T09:00:00Z"),
	).askAbout[0].transactionId;
	const { w, input, review } = reviewOf(
		personaRaw([{ transactionId: id, kind: "rough_day" }]),
	);
	const kinds = dayKinds(w, input);
	assert.deepEqual(kinds, ["rough_day"]);
	const llm = insightInput(review, [], kinds);
	assert.deepEqual(llm?.purchaseContext, ["rough_day"]);
	assert.equal(insightInput(review)?.purchaseContext, undefined);
	assert.match(INSIGHT_TASK, /rough_day.*gentle/);
	assert.match(INSIGHT_TASK, /impulse.*thank/i);
	assert.match(INSIGHT_TASK, /never shame/i);
});

test("context is open for today and yesterday only, Budapest days", () => {
	const now = at("2026-12-05T10:00:00Z"); // 11:00 on 5 Dec
	assert.equal(contextOpen(at("2026-12-05T09:00:00Z"), now), true);
	assert.equal(
		contextOpen(at("2026-12-03T23:30:00Z"), now),
		true,
		"00:30 on 4 Dec",
	);
	assert.equal(
		contextOpen(at("2026-12-03T22:30:00Z"), now),
		false,
		"23:30 on 3 Dec",
	);
	assert.equal(contextOpen(at("2026-12-06T09:00:00Z"), now), false, "future");
	assert.match(CONTEXT_CLOSED_MESSAGE, /today and yesterday/);
	assert.doesNotMatch(CONTEXT_CLOSED_MESSAGE, /can't|cannot|fail|error/i);
});

const noteInput: NoteClassifyInput = {
	note: "exam week, needed comfort food",
	purchase: {
		merchant: "Wolt",
		amount: "5200",
		currency: "HUF",
		category: "delivery",
	},
	calendarKinds: ["deadline"],
	goals: ["less delivery"],
};

test("a note goes to the model with the purchase, calendar kinds and goals, and a valid kind comes back", async () => {
	let seen: { task: string; input: Record<string, unknown> } | null = null;
	const classify = makeNoteClassifier({
		isLive: () => true,
		client: (async (opts: { task: string; input: Record<string, unknown> }) => {
			seen = opts;
			return { kind: "rough_day" };
		}) as never,
	});
	assert.equal(await classify(noteInput), "rough_day");
	assert.ok(seen);
	const s = seen as { task: string; input: Record<string, unknown> };
	assert.equal(s.task, NOTE_KIND_TASK);
	assert.deepEqual(s.input, noteInput);
	assert.doesNotMatch(JSON.stringify(s.input), /title/i);
});

test("with no key, an unclear answer, a bad kind, a failure or a timeout the note stays without a kind", async () => {
	const fake = (out: unknown) =>
		makeNoteClassifier({
			isLive: () => true,
			client: (async () => out) as never,
		});
	assert.equal(
		await makeNoteClassifier({ isLive: () => false })(noteInput),
		null,
	);
	assert.equal(await fake({ kind: "unclear" })(noteInput), null);
	assert.equal(await fake({ kind: "points_plus_100" })(noteInput), null);
	assert.equal(
		await makeNoteClassifier({
			isLive: () => true,
			client: (async () => {
				throw new Error("boom");
			}) as never,
		})(noteInput),
		null,
	);
	const slow = makeNoteClassifier(
		{
			isLive: () => true,
			client: (() => new Promise(() => {})) as never,
		},
		20,
	);
	assert.equal(await slow(noteInput), null);
});
