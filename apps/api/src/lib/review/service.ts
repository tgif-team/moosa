import { createHash } from "node:crypto";
import { and, db, eq, reviewCache, sql } from "@moosa/db";
import type {
	DailyReview,
	DayFeel,
	ReviewRangeItem,
	TodayResponse,
} from "@moosa/shared";
import { dayFeels } from "../checkin";
import { confirmedHabitRows } from "../habits/store";
import { computeDailyReview, type ScoreInput } from "../score/index";
import { addDays } from "../score/util";
import { aiUsesPurchaseDetails } from "../settings";
import { todayIn } from "./dates";
import { composeInsight, insightLlm, withFeel } from "./insight";
import {
	loadReviewWindow,
	type ReviewWindow,
	scoreInputFor,
	timelineFor,
} from "./load";
import { dayKinds, settleState } from "./settle";
import type { WeekDay } from "./weekly";

/**
 * Bump when the engine, the loader or the insight rules change in a way
 * that changes reviews for the same data: every cached review is then
 * recomputed on its next read.
 */
export const REVIEW_CACHE_VERSION = "review-v9";

/**
 * What the insight's wording depends on besides the day: the user's
 * "Let the AI read your purchase details" setting and, while it is on,
 * the habits they confirmed (the AI is told them).
 */
export type InsightContext = { ai: boolean; habitIds: string[] };

const NO_AI: InsightContext = { ai: false, habitIds: [] };

/**
 * A hash of everything the review is computed from. The day's check-in
 * (#66, feel and tags only) is part of it, so saving one rewrites that
 * day's insight; it never reaches the score input. Context snapshots
 * leave out `hoursSinceLastFoodPurchase`: the engine does not read it and
 * it depends on how far back the window was loaded, so a single-day and a
 * range request give the same fingerprint for the same day.
 */
export function fingerprint(
	input: ScoreInput,
	insight: InsightContext = NO_AI,
	dayFeel?: DayFeel,
): string {
	const canonical = {
		v: REVIEW_CACHE_VERSION,
		...input,
		contexts: input.contexts.map(
			({ hoursSinceLastFoodPurchase: _, ...rest }) => rest,
		),
		insight: {
			ai: insight.ai,
			habits: insight.ai ? [...insight.habitIds].sort() : [],
		},
		// Only when there is one, so days without a check-in keep their cache.
		...(dayFeel ? { feel: dayFeel } : {}),
	};
	return createHash("sha256").update(JSON.stringify(canonical)).digest("hex");
}

/** The user's setting and, with it on, their confirmed habits. */
async function insightContext(
	userId: string,
): Promise<InsightContext & { habits: string[] }> {
	const ai = await aiUsesPurchaseDetails(userId);
	const rows = ai ? await confirmedHabitRows(userId) : [];
	return {
		ai,
		habitIds: rows.map((r) => r.id),
		habits: rows.map((r) => r.text),
	};
}

type CacheRow = typeof reviewCache.$inferSelect;

async function cachedRows(userId: string, from: string, to: string) {
	const rows = await db
		.select()
		.from(reviewCache)
		.where(
			and(
				eq(reviewCache.userId, userId),
				sql`${reviewCache.date} >= ${from}::date`,
				sql`${reviewCache.date} <= ${to}::date`,
			),
		);
	return new Map(rows.map((r) => [r.date, r]));
}

/**
 * Stores one day's review. A rules insight never replaces a stored AI one for
 * the same data (#135): a range request that read the cache before the daily
 * request stored its text would otherwise undo it.
 */
export async function storeReview(
	userId: string,
	date: string,
	fp: string,
	review: DailyReview,
	insightSource: "rules" | "llm",
) {
	const values = {
		userId,
		date,
		fingerprint: fp,
		review: review as unknown as Record<string, unknown>,
		insightSource,
		computedAt: new Date(),
	};
	await db
		.insert(reviewCache)
		.values(values)
		.onConflictDoUpdate({
			target: [reviewCache.userId, reviewCache.date],
			set: {
				fingerprint: values.fingerprint,
				review: values.review,
				insightSource: values.insightSource,
				computedAt: values.computedAt,
			},
			setWhere: sql`excluded.insight_source = 'llm' or ${reviewCache.insightSource} <> 'llm' or ${reviewCache.fingerprint} <> excluded.fingerprint`,
		});
}

export type ReviewOutcome = {
	body: TodayResponse;
	cache: "hit" | "miss";
};

type Insight = Awaited<ReturnType<typeof composeInsight>>;

/** Insights being written now, by user, day and fingerprint. */
const writing = new Map<string, Promise<Insight>>();

/**
 * One AI call for requests that overlap on the same day and data (#188): the
 * later one waits for the first one's text. Per process.
 */
function insightOnce(
	key: string,
	write: () => Promise<Insight>,
): Promise<Insight> {
	let running = writing.get(key);
	if (!running) {
		running = write().finally(() => writing.delete(key));
		writing.set(key, running);
	}
	return running;
}

/** Fresh if the inputs did not change; recomputed (and stored) otherwise. */
async function reviewFor(
	userId: string,
	w: ReviewWindow,
	date: string,
	cached: CacheRow | undefined,
	withLlm: boolean,
	context: InsightContext & { habits: string[] },
	now: Date,
	dayFeel?: DayFeel,
): Promise<{ review: DailyReview; input: ScoreInput; hit: boolean }> {
	const { habits } = context;
	const input: ScoreInput = {
		...scoreInputFor(w, date),
		reviewIsToday: date === todayIn(now),
	};
	const kinds = dayKinds(w, input);
	const fp = fingerprint(input, context, dayFeel);
	const write = (review: DailyReview) =>
		insightOnce(`${userId}|${date}|${fp}`, () =>
			composeInsight(review, undefined, undefined, habits, kinds, dayFeel),
		);
	if (cached && cached.fingerprint === fp) {
		const review = cached.review as unknown as DailyReview;
		// A range request stores the rules insight; upgrade it once an LLM is wired.
		if (!withLlm || cached.insightSource === "llm" || !insightLlm.isLive)
			return { review, input, hit: true };
		const insight = await write(review);
		const upgraded = { ...review, insight: insight.text };
		if (insight.source === "llm")
			await storeReview(userId, date, fp, upgraded, "llm");
		return { review: upgraded, input, hit: true };
	}
	const computed = computeDailyReview(input);
	// The score is computed without the check-in; only the wording sees it.
	const insight = withLlm
		? await write(computed)
		: { text: withFeel(computed.insight, dayFeel), source: "rules" as const };
	const review = { ...computed, insight: insight.text };
	await storeReview(userId, date, fp, review, insight.source);
	return { review, input, hit: false };
}

/**
 * GET /api/review: the reviewed day's review plus its timeline. With the
 * user's "Let the AI read your purchase details" off, the insight keeps the
 * engine's own wording: the AI is not asked, so it sees neither the day's
 * breakdown nor the user's habits.
 */
export async function getDailyReview(
	userId: string,
	date: string,
	now: Date = new Date(),
): Promise<ReviewOutcome> {
	const [w, cached, context, feels] = await Promise.all([
		loadReviewWindow(userId, date, date),
		cachedRows(userId, date, date),
		insightContext(userId),
		dayFeels(userId, date, date),
	]);
	const { review, input, hit } = await reviewFor(
		userId,
		w,
		date,
		cached.get(date),
		context.ai,
		context,
		now,
		feels.get(date),
	);
	return {
		body: {
			...review,
			timeline: timelineFor(w, input),
			...settleState(w, input, review, now),
		},
		cache: hit ? "hit" : "miss",
	};
}

/** Each day's full review and purchase count, oldest first. */
export async function getReviewDays(
	userId: string,
	from: string,
	to: string,
	now: Date = new Date(),
): Promise<{ days: WeekDay[]; ai: boolean; hits: number; misses: number }> {
	// The same context as the daily review, so both share the cached day.
	const [w, cached, context, feels] = await Promise.all([
		loadReviewWindow(userId, from, to),
		cachedRows(userId, from, to),
		insightContext(userId),
		dayFeels(userId, from, to),
	]);
	const days: WeekDay[] = [];
	let hits = 0;
	for (let d = from; d <= to; d = addDays(d, 1)) {
		const { review, input, hit } = await reviewFor(
			userId,
			w,
			d,
			cached.get(d),
			false,
			context,
			now,
			feels.get(d),
		);
		if (hit) hits++;
		days.push({ review, purchases: timelineFor(w, input).length });
	}
	return { days, ai: context.ai, hits, misses: days.length - hits };
}

/** GET /api/review/range: score, tier and stage per day, oldest first. */
export async function getReviewRange(
	userId: string,
	from: string,
	to: string,
): Promise<{ days: ReviewRangeItem[]; hits: number; misses: number }> {
	const { days, hits, misses } = await getReviewDays(userId, from, to);
	return {
		days: days.map(({ review }) => ({
			date: review.date,
			stage: review.stage,
			score: review.score,
			tier: review.tier,
		})),
		hits,
		misses,
	};
}
