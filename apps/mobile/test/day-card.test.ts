import assert from "node:assert/strict";
import { test } from "node:test";
import type {
	AskAbout,
	GoalCheckIn,
	PurchaseContextResponse,
	ReviewTodayResponse,
	TodayResponse,
} from "@moosa/shared";
import {
	answeredLine,
	applyAnswer,
	applyAnswerToToday,
	askGoalSubject,
	daySide,
	isDayReview,
	isLastAsk,
	isTodayReview,
	NEW_RUN,
	nextAsk,
	type Run,
	type RunEvent,
	runProgress,
	runStep,
} from "../lib/day-card.ts";

const ask = (id: string): AskAbout => ({
	transactionId: id,
	merchant: `Shop ${id}`,
	amount: { amount: "4290", currency: "HUF" },
	reason: "off_goal",
	reasons: ["off_goal"],
});
const A = ask("a");
const B = ask("b");
const C = ask("c");

const play = (events: RunEvent[], from: Run = NEW_RUN) =>
	events.reduce(runStep, from);

test("the next purchase is the server's first that was not answered here", () => {
	assert.equal(nextAsk([A, B, C], []), A);
	assert.equal(nextAsk([A, B, C], ["a"]), B);
	// A refetch that still lists an answered purchase never asks it again.
	assert.equal(nextAsk([A], ["a"]), null);
	assert.equal(nextAsk([], []), null);
});

test("the bar is answered of all, and hidden with one to ask", () => {
	assert.equal(runProgress(3, 3), 0);
	assert.equal(runProgress(3, 2), 1 / 3);
	assert.equal(runProgress(3, 0), 1);
	assert.equal(runProgress(1, 1), null);
	assert.equal(runProgress(0, 0), null);
	// An older server that sends no counts: no bar, not a broken one.
	assert.equal(
		runProgress(undefined as unknown as number, undefined as unknown as number),
		null,
	);
});

test("the goal subject comes from the limit check-in that counted the purchase", () => {
	const checkIns = [
		{ type: "swap", transactionIds: ["a"] },
		{ type: "limit", subject: "delivery", transactionIds: ["b"] },
	] as unknown as GoalCheckIn[];
	assert.equal(askGoalSubject("b", checkIns), "delivery");
	assert.equal(askGoalSubject("a", checkIns), null);
	assert.equal(askGoalSubject("z", checkIns), null);
});

test("the line after an answer adds the day's score only when the save had it", () => {
	assert.equal(
		answeredLine("planned", "yesterday", 37),
		"Counted as planned. Yesterday is 37.",
	);
	assert.equal(
		answeredLine("impulse", "today", 33),
		"Counted as it was. Today is 33 so far.",
	);
	assert.equal(answeredLine("treat", "yesterday", null), "Counted as a treat.");
	assert.equal(
		answeredLine("needed", "yesterday", undefined),
		"Counted as needed.",
	);
});

const review = {
	date: "2026-12-04",
	score: 33,
	tier: { key: "low", label: "Off rhythm" },
	provisional: true,
	askAbout: [A, B],
	askLeft: 2,
	askTotal: 3,
	timeline: [],
	insight: "kept",
} as unknown as TodayResponse;

const saved = {
	context: null,
	date: "2026-12-04",
	score: 37,
	tier: { key: "low", label: "Off rhythm" },
	provisional: false,
	askAbout: [],
	askLeft: 0,
	askTotal: 3,
} as unknown as PurchaseContextResponse;

test("a saved answer moves the cached day at once and keeps the rest", () => {
	const next = applyAnswer(review, saved);
	assert.equal(next.score, 37);
	assert.equal(next.provisional, false);
	assert.deepEqual(next.askAbout, []);
	assert.equal(next.askLeft, 0);
	assert.equal(next.insight, "kept");
});

test("an answer for another day, or one without the day, changes nothing", () => {
	assert.equal(applyAnswer(review, { ...saved, date: "2026-12-03" }), review);
	assert.equal(applyAnswer(review, { context: null }), review);
});

test("only a day's review is taken for one under the review key", () => {
	assert.equal(isDayReview(review), true);
	assert.equal(isDayReview({ from: "a", to: "b", days: [] }), false);
	assert.equal(isDayReview(undefined), false);
});

test("a tap shows the chosen chip first, then the answer side", () => {
	const picked = play([{ type: "pick", ask: A, kind: "planned", last: false }]);
	assert.deepEqual(daySide(picked, [A, B]), {
		side: "ask",
		ask: A,
		picked: "planned",
	});
	const shown = runStep(picked, { type: "show" });
	assert.equal(daySide(shown, [A, B]).side, "answer");
});

test("the next purchase comes in once the answer is saved and held, in either order", () => {
	const start: RunEvent[] = [
		{ type: "pick", ask: A, kind: "planned", last: false },
		{ type: "show" },
	];
	for (const rest of [
		[
			{ type: "saved", id: "a", score: 37 },
			{ type: "held", id: "a" },
		],
		[
			{ type: "held", id: "a" },
			{ type: "saved", id: "a", score: 37 },
		],
	] as RunEvent[][]) {
		const [first, second] = rest as [RunEvent, RunEvent];
		const mid = play([...start, first]);
		assert.equal(daySide(mid, [B]).side, "answer");
		const done = runStep(mid, second);
		assert.deepEqual(done.answered, ["a"]);
		assert.deepEqual(daySide(done, [B]), { side: "ask", ask: B, picked: null });
	}
});

test("the answer side carries the day's score from the save", () => {
	const run = play([
		{ type: "pick", ask: A, kind: "planned", last: false },
		{ type: "show" },
		{ type: "saved", id: "a", score: 37 },
	]);
	assert.equal(run.turn?.score, 37);
});

test("a second tap while an answer is on its way is ignored", () => {
	const run = play([
		{ type: "pick", ask: A, kind: "planned", last: false },
		{ type: "pick", ask: A, kind: "impulse", last: false },
	]);
	assert.equal(run.turn?.kind, "planned");
});

test("a failed save brings the question back with nothing counted", () => {
	const run = play([
		{ type: "pick", ask: A, kind: "planned", last: false },
		{ type: "show" },
		{ type: "held", id: "a" },
		{ type: "failed", id: "a" },
	]);
	assert.equal(run.failed, true);
	assert.deepEqual(run.answered, []);
	assert.deepEqual(daySide(run, [A, B]), { side: "ask", ask: A, picked: null });
	// The next tap clears the line.
	const again = runStep(run, {
		type: "pick",
		ask: A,
		kind: "needed",
		last: false,
	});
	assert.equal(again.failed, false);
});

test("a late save or an old timer for another purchase changes nothing", () => {
	const run = play([
		{ type: "pick", ask: B, kind: "planned", last: false },
		{ type: "show" },
	]);
	assert.equal(runStep(run, { type: "saved", id: "a", score: 1 }), run);
	assert.equal(runStep(run, { type: "held", id: "a" }), run);
	assert.equal(runStep(run, { type: "failed", id: "a" }), run);
	assert.equal(runStep(NEW_RUN, { type: "held", id: "a" }), NEW_RUN);
});

test("the run ends after the day's last answer, and only when this visit gave one", () => {
	// Nothing to ask and nothing answered here: no card.
	assert.deepEqual(daySide(NEW_RUN, []), { side: "none" });
	const run = play([
		{ type: "pick", ask: C, kind: "treat", last: true },
		{ type: "show" },
		{ type: "saved", id: "c", score: 41 },
		{ type: "held", id: "c" },
	]);
	// A refetch that still lists it does not reopen the day.
	assert.deepEqual(daySide(run, [C]), { side: "end" });
	assert.deepEqual(daySide(run, []), { side: "end" });
	// A purchase that arrives afterwards is asked about again.
	assert.equal(daySide(run, [A]).side, "ask");
});

test("the end does not stay: once closed the card is gone until there is something to ask", () => {
	const ended = play([
		{ type: "pick", ask: C, kind: "treat", last: true },
		{ type: "show" },
		{ type: "saved", id: "c", score: 41 },
		{ type: "held", id: "c" },
	]);
	const closed = runStep(ended, { type: "close" });
	assert.deepEqual(daySide(closed, []), { side: "none" });
	// A purchase that arrives later is asked about, and its answer ends the
	// run again.
	assert.equal(daySide(closed, [A]).side, "ask");
	const again = play(
		[
			{ type: "pick", ask: A, kind: "planned", last: true },
			{ type: "show" },
			{ type: "saved", id: "a", score: 44 },
			{ type: "held", id: "a" },
		],
		closed,
	);
	assert.deepEqual(daySide(again, []), { side: "end" });
});

test("closing never cuts an answer short", () => {
	const run = play([
		{ type: "pick", ask: A, kind: "planned", last: false },
		{ type: "show" },
	]);
	assert.equal(runStep(run, { type: "close" }), run);
});

test("the last ask is the only one left unanswered", () => {
	assert.equal(isLastAsk([A, B], []), false);
	assert.equal(isLastAsk([A, B], ["a"]), true);
	assert.equal(isLastAsk([C], []), true);
});

test("an answer moves that day in today's days and its column", () => {
	const week = {
		date: "2026-12-04",
		range: [
			{ date: "2026-12-03", score: 30, tier: saved.tier },
			{ date: "2026-12-04", score: 33, tier: review.tier },
		],
		days: [review, { ...review, date: "2026-12-03", score: 30 }],
	} as unknown as ReviewTodayResponse;
	const next = applyAnswerToToday(week, saved);
	assert.equal(next.days[0]?.score, 37);
	assert.equal(next.days[0]?.provisional, false);
	assert.equal(next.days[1], week.days[1]);
	assert.equal(next.range[1]?.score, 37);
	assert.equal(next.range[1]?.tier, saved.tier);
	assert.equal(next.range[0], week.range[0]);
});

test("an answer for a day outside today's seven changes nothing", () => {
	const week = {
		date: "2026-12-04",
		range: [{ date: "2026-12-04", score: 33, tier: review.tier }],
		days: [review],
	} as unknown as ReviewTodayResponse;
	assert.equal(
		applyAnswerToToday(week, { ...saved, date: "2026-11-01" }),
		week,
	);
});

test("isTodayReview tells the shapes apart", () => {
	const week = {
		date: "2026-12-04",
		range: [],
		days: [review],
	} as unknown as ReviewTodayResponse;
	assert.equal(isTodayReview(week), true);
	assert.equal(isTodayReview(review), false);
	assert.equal(
		isTodayReview({ from: "2026-11-06", to: "2026-12-04", days: [] }),
		false,
	);
});

test("words alone: pick with a null kind, and the save's kind fills it in", () => {
	const picked = play([{ type: "pick", ask: A, kind: null, last: false }]);
	assert.equal(picked.turn?.kind, null);
	assert.equal(picked.turn?.fromWords, true);
	assert.deepEqual(daySide(picked, [A]), { side: "ask", ask: A, picked: null });
	const saved = runStep(picked, { type: "saved", id: "a", kind: "treat" });
	assert.equal(saved.turn?.kind, "treat");
	assert.equal(saved.turn?.fromWords, true);
	// A save with no kind keeps the null: Moosa could not file the words.
	const unfiled = runStep(picked, { type: "saved", id: "a", kind: null });
	assert.equal(unfiled.turn?.kind, null);
	const tapped = play([{ type: "pick", ask: A, kind: "planned", last: false }]);
	assert.equal(tapped.turn?.fromWords, false);
	// A saved kind never replaces a tapped one when none is sent.
	assert.equal(
		runStep(tapped, { type: "saved", id: "a" }).turn?.kind,
		"planned",
	);
});

test("undo returns to the same purchase through run.again", () => {
	const run = play([
		{ type: "pick", ask: A, kind: "planned", last: false },
		{ type: "saved", id: "a" },
		{ type: "show" },
		{ type: "undo", id: "a" },
	]);
	assert.equal(run.turn, null);
	assert.equal(run.again, A);
	assert.equal(run.failed, false);
	assert.deepEqual(run.answered, []);
	// The same purchase shows first, even before the server's list.
	assert.deepEqual(daySide(run, [B, A]), { side: "ask", ask: A, picked: null });
	// Picking again clears it.
	assert.equal(
		runStep(run, { type: "pick", ask: A, kind: "needed", last: false }).again,
		null,
	);
	// An undo for another purchase changes nothing.
	const mid = play([{ type: "pick", ask: A, kind: "planned", last: false }]);
	assert.equal(runStep(mid, { type: "undo", id: "b" }), mid);
});

test("a failed save sets again and says failed", () => {
	const run = play([
		{ type: "pick", ask: A, kind: "planned", last: false },
		{ type: "failed", id: "a" },
	]);
	assert.equal(run.failed, true);
	assert.equal(run.again, A);
	assert.equal(daySide(run, [B]).side, "ask");
	assert.equal((daySide(run, [B]) as { ask: AskAbout }).ask, A);
});

test("a settled turn clears again", () => {
	const run = play([
		{ type: "pick", ask: A, kind: "planned", last: false },
		{ type: "saved", id: "a" },
		{ type: "held", id: "a" },
	]);
	assert.equal(run.again, null);
	assert.deepEqual(run.answered, ["a"]);
});

test("words Moosa could not file say they are saved", () => {
	assert.equal(answeredLine(null, "yesterday", 40), "Your words are saved.");
});
