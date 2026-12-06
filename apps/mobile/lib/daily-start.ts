import type { ContributorKey, Money, TodayResponse } from "@moosa/shared";
import { contributorLabel, formatTime, sumMoney } from "./display";

/**
 * The daily start (#315): the first open of each day is a short flow, one
 * thing per screen. Yesterday at a glance (the score and what moved it),
 * then what only you can fill in (the purchases still waiting and how the
 * day felt), then the one thing for today. Later opens that day go straight
 * to a calm Today. Pure, so the rules and the words are tested without a
 * phone (test/daily-start.test.ts).
 */

/** Every day's typical score: SCORE.md calibrates your usual day to 60. */
export const TYPICAL = 60;

/** The steps, in order. */
export const START_STEPS = ["yesterday", "fill", "today"] as const;
export type StartStep = (typeof START_STEPS)[number];

/**
 * Whether the flow opens now: once per calendar day, the first time Today
 * is opened, once yesterday's review is there. `done` is the last date the
 * flow was finished or skipped on this phone: `undefined` while the phone
 * has not answered yet (then nothing is decided), `null` for never.
 */
export function startDue(input: {
	done: string | null | undefined;
	today: string;
	/** Yesterday's review has loaded. */
	ready: boolean;
}): boolean {
	return input.ready && input.done !== undefined && input.done !== input.today;
}

/**
 * The steps this morning needs. "fill" is left out when there is nothing
 * to fill in: no purchase waiting and yesterday's feel already given.
 */
export function startSteps(input: {
	questions: number;
	checkedIn: boolean;
}): StartStep[] {
	const fill = input.questions > 0 || !input.checkedIn;
	return START_STEPS.filter((s) => s !== "fill" || fill);
}

/** One line of "what moved it": a part of the score, led by its purchase. */
export type MovedRow = {
	key: ContributorKey;
	/** Signed points against the typical day; their sum is the day's gap. */
	points: number;
	/** The purchase's name and time, or the part's name without one. */
	title: string;
	/** The part's own reason, from the score engine. */
	detail: string;
	/** The purchase or purchases behind it, when there are any. */
	amount: Money | null;
	/** The purchase a tap opens: the biggest one behind the part. */
	transactionId: string | null;
};

type Contributor = TodayResponse["contributors"][number];
type Item = TodayResponse["timeline"][number];

/**
 * Each counted part's share of the gap from a typical day, in whole points.
 * A part's pull is (value − 60) × its weight among the counted parts. The
 * personal calibration then shifts the whole day, so when the pulls point
 * the same way as the gap they are scaled to add up to it exactly (largest
 * remainder rounding); otherwise each pull is shown as it is.
 */
export function partPoints(
	contributors: readonly Contributor[],
	score: number,
): { key: ContributorKey; points: number }[] {
	const counted = contributors.filter(
		(c): c is Contributor & { value: number } => c.value !== null,
	);
	const weights = counted.reduce((s, c) => s + c.weight, 0);
	if (counted.length === 0 || weights <= 0) return [];
	const raw = counted.map((c) => ({
		key: c.key,
		pull: ((c.value - TYPICAL) * c.weight) / weights,
	}));
	const total = raw.reduce((s, r) => s + r.pull, 0);
	const gap = score - TYPICAL;
	const scale =
		gap !== 0 && total !== 0 && Math.sign(gap) === Math.sign(total)
			? gap / total
			: 1;
	const exact = raw.map((r) => r.pull * scale);
	const target = scale === 1 ? Math.round(total) : gap;
	return roundToTotal(exact, target).map((points, i) => ({
		key: raw[i].key,
		points,
	}));
}

/** Rounds each value so the whole numbers add up to `target`. */
export function roundToTotal(values: readonly number[], target: number) {
	const floors = values.map((v) => Math.floor(v));
	let left = target - floors.reduce((s, v) => s + v, 0);
	const order = values
		.map((v, i) => ({ i, frac: v - Math.floor(v) }))
		.sort((a, b) => b.frac - a.frac);
	const out = [...floors];
	for (const { i } of order) {
		if (left <= 0) break;
		out[i] += 1;
		left -= 1;
	}
	return out;
}

/**
 * What moved the day, biggest first, each part led by its biggest purchase
 * ("Wolt, 22:40", 6 220 Ft). Parts that moved it by less than a point are
 * left out: they did not move it.
 */
export function movedRows(review: TodayResponse): MovedRow[] {
	if (review.score === null) return [];
	const byId = new Map(review.timeline.map((t) => [t.id, t]));
	const points = new Map(
		partPoints(review.contributors, review.score).map((p) => [p.key, p.points]),
	);
	const rows: MovedRow[] = [];
	for (const c of review.contributors) {
		const p = points.get(c.key);
		if (p === undefined || p === 0) continue;
		const behind = c.transactionIds
			.map((id) => byId.get(id))
			.filter((t): t is Item => t !== undefined)
			.sort((a, b) => Number(b.money.amount) - Number(a.money.amount));
		const lead = behind[0];
		rows.push({
			key: c.key,
			points: p,
			title: lead
				? purchaseTitle(lead, behind.length)
				: contributorLabel(c.key),
			detail: c.reason,
			amount: behind.length > 0 ? sumMoney(behind.map((t) => t.money)) : null,
			transactionId: lead?.id ?? null,
		});
	}
	return mergeSamePurchase(rows).sort(
		(a, b) => Math.abs(b.points) - Math.abs(a.points),
	);
}

/**
 * One purchase can move two parts (a late Wolt order is both over the
 * goal and unplanned). Shown twice it reads like a duplicate, so parts led
 * by the same single purchase become one row: their points added, the
 * reason of the part that moved it most. A part spread over several
 * purchases ("Wolt and 2 more") stays its own row.
 */
export function mergeSamePurchase(rows: readonly MovedRow[]): MovedRow[] {
	const out: MovedRow[] = [];
	for (const r of rows) {
		const same = r.transactionId
			? out.find(
					(o) => o.transactionId === r.transactionId && o.title === r.title,
				)
			: undefined;
		if (!same) {
			out.push({ ...r });
			continue;
		}
		const lead = Math.abs(r.points) > Math.abs(same.points) ? r : same;
		Object.assign(same, {
			key: lead.key,
			detail: lead.detail,
			title: lead.title,
			amount: lead.amount,
			points: same.points + r.points,
		});
	}
	return out.filter((r) => r.points !== 0);
}

/** "Wolt, 22:40", or "Wolt and 2 more" when a part holds several purchases. */
export function purchaseTitle(lead: Item, count: number): string {
	const name = lead.merchantName ?? lead.merchantRaw;
	if (count > 1) return `${name} and ${count - 1} more`;
	return lead.context.timeOfDay !== null
		? `${name}, ${formatTime(lead.occurredAt)}`
		: name;
}

/** "+3", "−11": a typographic minus, never a hyphen. */
export function signed(points: number): string {
	return points > 0 ? `+${points}` : `−${Math.abs(points)}`;
}

/** The parts that sat the day out, as one quiet line, or null. */
export function satOutLine(
	contributors: readonly Contributor[],
): string | null {
	const out = contributors
		.filter((c) => c.value === null)
		.map((c) => contributorLabel(c.key).toLowerCase());
	if (out.length === 0) return null;
	const counted = contributors.some((c) => c.value !== null);
	return `${counted ? "Didn't count this time" : "Not counted yet"}: ${listWords(out)}.`;
}

/** "a", "a and b", "a, b and c". */
export function listWords(words: readonly string[]): string {
	if (words.length <= 1) return words[0] ?? "";
	return `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
}

/** The line under the number: how far the day is from your typical one. */
export function gapLine(score: number, moved: boolean): string {
	if (!moved) return `Nothing moved it: ${TYPICAL} is your typical day.`;
	if (score === TYPICAL) return `Right on your typical day, ${TYPICAL}.`;
	const gap = Math.abs(score - TYPICAL);
	return score > TYPICAL
		? `${gap} above your typical day.`
		: `${gap} below your typical day.`;
}

/** One thing that moves today's score, for the score sheet. */
export type TodayMove = {
	title: string;
	detail: string;
	/** Where a tap goes; null when the line is the whole point. */
	href: "/goals" | "/questions" | null;
};

/**
 * "Move today's score" (#315): at most two things to do today, from what
 * the engine already knows. Moosa's step first, then the goal's room or
 * what is safe to spend. A day where nothing counted gets the ways to make
 * today count instead: a first goal, the purchases waiting to be sorted.
 */
export function todayMoves(input: {
	/** Moosa's step for today, from yesterday's insight. */
	tip: string | null;
	/** The lead goal's room today: "Food delivery", "2 000 Ft". */
	room: { label: string; amount: string } | null;
	/** What is safe to spend per day, with its "until payday" words. */
	safe: { amount: string; until: string } | null;
	counted: boolean;
	hasGoals: boolean;
	toSort: number;
}): TodayMove[] {
	const moves: TodayMove[] = [];
	if (!input.counted) {
		if (!input.hasGoals)
			moves.push({
				title: "Set a goal",
				detail: "Goals carry the most weight in your score.",
				href: "/goals",
			});
		if (input.toSort > 0)
			moves.push({
				title:
					input.toSort === 1
						? "1 purchase to sort"
						: `${input.toSort} purchases to sort`,
				detail: "Planned or on a whim: your answer counts.",
				href: "/questions",
			});
	}
	if (input.tip)
		moves.push({
			title: input.tip.charAt(0).toUpperCase() + input.tip.slice(1),
			detail: "Moosa's step for today",
			href: null,
		});
	if (input.room)
		moves.push({
			title: `${input.room.amount} of ${input.room.label.toLowerCase()} room today`,
			detail: "Inside it, the goal keeps its pace.",
			href: "/goals",
		});
	else if (input.safe)
		moves.push({
			title: `Stay under ${input.safe.amount} today`,
			detail: `What's safe to spend a day ${input.safe.until}`,
			href: null,
		});
	return moves.slice(0, 2);
}

/** The flow's titles. "Your Saturday" names yesterday; "Your Sunday" today. */
export function dayTitle(date: string): string {
	const d = new Date(`${date}T12:00:00`);
	return `Your ${d.toLocaleDateString("en-GB", { weekday: "long" })}`;
}

export const startCopy = {
	skip: "Skip",
	next: "Next",
	start: "Start my day",
	moved: "What moved it",
	quiet: "A quiet day: nothing moved your score.",
	fillTitle: "Fill in yesterday",
	fillWhy: "Only you know these. Your answer can move the score.",
	feelOnly: "How did yesterday feel?",
	feelAfter: "And how did the day feel?",
	feelWhy: "Just for context. It never changes your score.",
	addWords: "Add a word or a line",
	todayWhy: "One thing for today, then you're set.",
	safe: "Safe to spend today",
	finishRow: (left: number) =>
		left === 1
			? "1 thing left for yesterday"
			: `${left} things left for yesterday`,
	finishDetail: "Under a minute",
	/** The score's change while you answer: "Yesterday 35 → 38". */
	change: (from: number, to: number) => `Yesterday ${from} → ${to}`,
} as const;
