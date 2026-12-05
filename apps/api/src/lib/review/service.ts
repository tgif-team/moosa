import { createHash } from "node:crypto";
import { and, db, eq, reviewCache, sql } from "@moosa/db";
import type {
	DailyReview,
	ReviewRangeItem,
	TodayResponse,
} from "@moosa/shared";
import { confirmedHabitRows } from "../habits/store";
import { computeDailyReview, type ScoreInput } from "../score/index";
import { addDays } from "../score/util";
import { aiUsesPurchaseDetails } from "../settings";
import { todayIn } from "./dates";
import { composeInsight, insightLlm } from "./insight";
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
 * A hash of everything the review is computed from. Context snapshots
 * leave out `hoursSinceLastFoodPurchase`: the engine does not read it and
 * it depends on how far back the window was loaded, so a single-day and a
 * range request give the same fingerprint for the same day.
 */
export function fingerprint(
	input: ScoreInput,
	insight: InsightContext = NO_AI,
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
	};
	return createHash("sha256").update(JSON.stringify(canonical)).digest("hex");
}

/** The user's setting and, with it on, their confirmed habits. */
export async function insightContext(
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

export async function cachedRows(userId: string, from: string, to: string) {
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

export type DayRow = {
	date: string;
	fingerprint: string;
	review: DailyReview;
	insightSource: "rules" | "llm";
};

export async function storeDays(userId: string, rows: DayRow[]) {
	if (rows.length === 0) return;
	const computedAt = new Date();
	await db
		.insert(reviewCache)
		.values(
			rows.map((r) => ({
				userId,
				date: r.date,
				fingerprint: r.fingerprint,
				review: r.review as unknown as Record<string, unknown>,
				insightSource: r.insightSource,
				computedAt,
			})),
		)
		.onConflictDoUpdate({
			target: [reviewCache.userId, reviewCache.date],
			set: {
				fingerprint: sql`excluded.fingerprint`,
				review: sql`excluded.review`,
				insightSource: sql`excluded.insight_source`,
				computedAt: sql`excluded.computed_at`,
			},
			setWhere: sql`not (review_cache.insight_source = 'llm' and review_cache.fingerprint = excluded.fingerprint and excluded.insight_source = 'rules')`,
		});
}

export type ReviewOutcome = {
	body: TodayResponse;
	cache: "hit" | "miss";
};

export function computeDay(
	w: ReviewWindow,
	date: string,
	cached: CacheRow | undefined,
	context: InsightContext,
	now: Date,
) {
	const input: ScoreInput = {
		...scoreInputFor(w, date),
		reviewIsToday: date === todayIn(now),
	};
	const kinds = dayKinds(w, input);
	const fp = fingerprint(input, context);
	if (cached && cached.fingerprint === fp)
		return {
			review: cached.review as unknown as DailyReview,
			input,
			kinds,
			fingerprint: fp,
			hit: true,
		};
	return {
		review: computeDailyReview(input),
		input,
		kinds,
		fingerprint: fp,
		hit: false,
	};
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
	const [w, cached, context] = await Promise.all([
		loadReviewWindow(userId, date, date),
		cachedRows(userId, date, date),
		insightContext(userId),
	]);
	const cachedRow = cached.get(date);
	const day = computeDay(w, date, cachedRow, context, now);
	const { input, hit } = day;
	let review = day.review;
	if (!hit) {
		if (context.ai) {
			const insight = await composeInsight(
				review,
				undefined,
				undefined,
				context.habits,
				day.kinds,
			);
			review = { ...review, insight: insight.text };
			await storeDays(userId, [
				{
					date,
					fingerprint: day.fingerprint,
					review,
					insightSource: insight.source,
				},
			]);
		} else {
			await storeDays(userId, [
				{
					date,
					fingerprint: day.fingerprint,
					review,
					insightSource: "rules",
				},
			]);
		}
	} else if (
		context.ai &&
		cachedRow?.insightSource !== "llm" &&
		insightLlm.isLive
	) {
		const insight = await composeInsight(
			review,
			undefined,
			undefined,
			context.habits,
			day.kinds,
		);
		review = { ...review, insight: insight.text };
		if (insight.source === "llm")
			await storeDays(userId, [
				{
					date,
					fingerprint: day.fingerprint,
					review,
					insightSource: "llm",
				},
			]);
	}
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
	const [w, cached, context] = await Promise.all([
		loadReviewWindow(userId, from, to),
		cachedRows(userId, from, to),
		insightContext(userId),
	]);
	const days: WeekDay[] = [];
	const misses: DayRow[] = [];
	for (let d = from; d <= to; d = addDays(d, 1)) {
		const { review, input, hit, fingerprint } = computeDay(
			w,
			d,
			cached.get(d),
			context,
			now,
		);
		if (!hit)
			misses.push({
				date: d,
				fingerprint,
				review,
				insightSource: "rules",
			});
		days.push({ review, purchases: timelineFor(w, input).length });
	}
	await storeDays(userId, misses);
	const hits = days.length - misses.length;
	return { days, ai: context.ai, hits, misses: misses.length };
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
