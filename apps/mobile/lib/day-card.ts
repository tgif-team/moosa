import type {
	AskAbout,
	GoalCheckIn,
	PurchaseContextKind,
	PurchaseContextResponse,
	ReviewTodayResponse,
	TodayResponse,
} from "@moosa/shared";
import { answerLine, type DayWord, dayScoreLine } from "./today-copy";

// The day card (#107): what it asks next, what it says after an answer and
// when its run is over. Plain functions and one reducer, so the card itself
// only draws. Nothing here is stored: a run is what the card saw happen in
// this visit.

/** How long the answer side stays before the next purchase comes in, in ms. */
export const ANSWER_HOLD_MS = 1600;

/** How long the end of the run stays before the card leaves, in ms. */
export const END_HOLD_MS = 4000;

/** The next purchase to ask about: the server's first that was not answered in this visit. */
export function nextAsk(
	askAbout: readonly AskAbout[],
	answered: readonly string[],
): AskAbout | null {
	return askAbout.find((a) => !answered.includes(a.transactionId)) ?? null;
}

/**
 * The run's bar, answered of all (0..1). Null when the day asks about one
 * purchase or none: a bar with one step says nothing.
 */
export function runProgress(askTotal: number, askLeft: number): number | null {
	if (!(askTotal > 1)) return null;
	const done = (askTotal - askLeft) / askTotal;
	return Number.isNaN(done) ? 0 : Math.min(1, Math.max(0, done));
}

/** The subject of the limit goal a purchase counted against, when the day has one. */
export function askGoalSubject(
	transactionId: string,
	checkIns: readonly GoalCheckIn[],
): string | null {
	for (const c of checkIns)
		if (c.type === "limit" && c.transactionIds.includes(transactionId))
			return c.subject;
	return null;
}

/**
 * The line after an answer: "Counted as planned. Yesterday is 37." The
 * second sentence only when the save came back with the day's score.
 */
export function answeredLine(
	kind: PurchaseContextKind,
	day: DayWord,
	score: number | null | undefined,
): string {
	const counted = answerLine(kind);
	return typeof score === "number"
		? `${counted} ${dayScoreLine(day, score)}`
		: counted;
}

/** A cached day's review, among everything kept under the review key. */
export function isDayReview(data: unknown): data is TodayResponse {
	return (
		typeof data === "object" &&
		data !== null &&
		"date" in data &&
		"timeline" in data
	);
}

/**
 * A saved answer's day written over the cached review of the same day, so
 * the hero moves at once and does not wait for the refetch. Another day, or
 * an answer that came back without the day, changes nothing.
 */
export function applyAnswer(
	review: TodayResponse,
	saved: Partial<PurchaseContextResponse>,
): TodayResponse {
	if (saved.date === undefined || saved.date !== review.date) return review;
	if (saved.score === undefined || saved.tier === undefined) return review;
	return {
		...review,
		score: saved.score,
		tier: saved.tier,
		provisional: saved.provisional ?? review.provisional,
		askAbout: saved.askAbout ?? review.askAbout,
		askLeft: saved.askLeft ?? review.askLeft,
		askTotal: saved.askTotal ?? review.askTotal,
	};
}

/** The one-request Today payload, as opposed to a single day's review. */
export function isTodayReview(data: unknown): data is ReviewTodayResponse {
	return (
		typeof data === "object" &&
		data !== null &&
		"days" in data &&
		"range" in data &&
		Array.isArray(data.days) &&
		Array.isArray(data.range)
	);
}

/**
 * A saved answer written over the cached Today payload: the matching day in
 * `days` and its column in `range`, so both move with the tap. Nothing
 * matching returns the same payload.
 */
export function applyAnswerToToday(
	data: ReviewTodayResponse,
	saved: Partial<PurchaseContextResponse>,
): ReviewTodayResponse {
	const days = data.days.map((day) => applyAnswer(day, saved));
	const score = saved.score;
	const tier = saved.tier;
	const hit =
		score !== undefined &&
		tier !== undefined &&
		data.range.some((item) => item.date === saved.date);
	const range = hit
		? data.range.map((item) =>
				item.date === saved.date ? { ...item, score, tier } : item,
			)
		: data.range;
	if (!hit && days.every((day, i) => day === data.days[i])) return data;
	return { ...data, days, range };
}

/** One answer on its way: from the tap until the next purchase comes in. */
export type Turn = {
	ask: AskAbout;
	kind: PurchaseContextKind;
	/** The day's last purchase to ask about: its answer settles the day. */
	last: boolean;
	/** The answer side is up. Before that the question shows the chosen chip. */
	shown: boolean;
	saved: boolean;
	/** The hold is over: 1.6 s passed, or the card was tapped. */
	held: boolean;
	/** The day's score from the save, when it came with one. */
	score?: number | null;
};

export type Run = {
	/** Purchases answered in this visit, by transaction id. */
	answered: readonly string[];
	turn: Turn | null;
	/** The last save failed: the question is back, with the line saying so. */
	failed: boolean;
	/** The end was shown and the card has left: it does not stay for good. */
	closed: boolean;
};

export const NEW_RUN: Run = {
	answered: [],
	turn: null,
	failed: false,
	closed: false,
};

export type RunEvent =
	| { type: "pick"; ask: AskAbout; kind: PurchaseContextKind; last: boolean }
	| { type: "show" }
	| { type: "saved"; id: string; score?: number | null }
	| { type: "failed"; id: string }
	| { type: "held"; id: string }
	| { type: "close" };

// The turn ends when it is both saved and held, whichever comes second.
function settle(run: Run, turn: Turn): Run {
	if (!(turn.saved && turn.held)) return { ...run, turn };
	return {
		answered: [...run.answered, turn.ask.transactionId],
		turn: null,
		failed: false,
		closed: false,
	};
}

/**
 * One answer at a time. A second tap while one is on its way is ignored, and
 * an event for a purchase that is no longer the turn (a late save, an old
 * timer) changes nothing, so the card never shows a line for the wrong one.
 */
export function runStep(run: Run, event: RunEvent): Run {
	const { turn } = run;
	// The card has left after the end. A turn on its way is never cut short.
	if (event.type === "close") return turn ? run : { ...run, closed: true };
	if (event.type === "pick") {
		if (turn) return run;
		return {
			...run,
			failed: false,
			closed: false,
			turn: {
				ask: event.ask,
				kind: event.kind,
				last: event.last,
				shown: false,
				saved: false,
				held: false,
			},
		};
	}
	if (!turn) return run;
	if (event.type === "show")
		return turn.shown ? run : { ...run, turn: { ...turn, shown: true } };
	if (event.id !== turn.ask.transactionId) return run;
	if (event.type === "failed") return { ...run, turn: null, failed: true };
	if (event.type === "saved")
		return settle(run, { ...turn, saved: true, score: event.score });
	return settle(run, { ...turn, held: true });
}

/** What the card's slot holds right now. */
export type DaySide =
	| { side: "ask"; ask: AskAbout; picked: PurchaseContextKind | null }
	| { side: "answer"; turn: Turn }
	| { side: "end" }
	| { side: "none" };

/**
 * The question while there is one, the answer side during a turn, and the
 * end once this visit answered the day's last. The end stays a few seconds
 * and then the card leaves; with nothing to ask there is no card at all. A
 * purchase that arrives after the end is asked about again.
 */
export function daySide(run: Run, askAbout: readonly AskAbout[]): DaySide {
	const { turn } = run;
	if (turn?.shown) return { side: "answer", turn };
	if (turn) return { side: "ask", ask: turn.ask, picked: turn.kind };
	const ask = nextAsk(askAbout, run.answered);
	if (ask) return { side: "ask", ask, picked: null };
	return run.answered.length > 0 && !run.closed
		? { side: "end" }
		: { side: "none" };
}

/** Whether the purchase now asked about is the day's last one left. */
export function isLastAsk(
	askAbout: readonly AskAbout[],
	answered: readonly string[],
): boolean {
	return (
		askAbout.filter((a) => !answered.includes(a.transactionId)).length <= 1
	);
}
