import { createHash } from "node:crypto";
import { and, db, eq, reviewCache, sql } from "@moosa/db";
import {
	type DailyReview,
	type DayFeel,
	type ReviewRangeItem,
	type ReviewTodayResponse,
	TODAY_FULL_DAYS,
	TODAY_RANGE_DAYS,
	type TodayResponse,
} from "@moosa/shared";
import { dayFeels } from "../checkin";
import { confirmedHabitRows } from "../habits/store";
import { hiddenKeys, maskPeople } from "../money/store";
import { refreshLater } from "../moosa/refresh";
import {
	computeDailyReview,
	reviewedPurchases,
	type ScoreInput,
} from "../score/index";
import { addDays } from "../score/util";
import { aiUsesPurchaseDetails } from "../settings";
import { todayIn } from "./dates";
import { composeInsight, insightLlm, withFeel } from "./insight";
import {
	loadReviewWindow,
	loadStoredWindow,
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
export const REVIEW_CACHE_VERSION = "review-v11";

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

export function storeReview(
	userId: string,
	date: string,
	fp: string,
	review: DailyReview,
	insightSource: "rules" | "llm",
) {
	return storeDays(userId, [{ date, fingerprint: fp, review, insightSource }]);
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

export function computeDay(
	w: ReviewWindow,
	date: string,
	cached: CacheRow | undefined,
	context: InsightContext,
	now: Date,
	dayFeel?: DayFeel,
) {
	const input: ScoreInput = {
		...scoreInputFor(w, date),
		reviewIsToday: date === todayIn(now),
	};
	const kinds = dayKinds(w, input);
	const fp = fingerprint(input, context, dayFeel);
	if (cached && cached.fingerprint === fp) {
		const review = cached.review as unknown as DailyReview;
		return {
			review,
			raw: review,
			input,
			kinds,
			fingerprint: fp,
			hit: true,
		};
	}
	const raw = computeDailyReview(input);
	return {
		review: { ...raw, insight: withFeel(raw.insight, dayFeel) },
		raw,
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
	const [w, cached, context, feels, hidden] = await Promise.all([
		loadReviewWindow(userId, date, date),
		cachedRows(userId, date, date),
		insightContext(userId),
		dayFeels(userId, date, date),
		hiddenKeys(userId),
	]);
	const cachedRow = cached.get(date);
	const dayFeel = feels.get(date);
	const day = computeDay(w, date, cachedRow, context, now, dayFeel);
	const { input, hit } = day;
	let review = day.review;
	const write = (source: DailyReview) =>
		insightOnce(`${userId}|${date}|${day.fingerprint}`, () =>
			composeInsight(
				source,
				undefined,
				undefined,
				context.habits,
				day.kinds,
				dayFeel,
				reviewedPurchases({
					...input,
					transactions: maskPeople(input.transactions, hidden),
				}),
			),
		);
	if (!hit) {
		const insight = context.ai
			? await write(day.raw)
			: { text: review.insight, source: "rules" as const };
		review = { ...review, insight: insight.text };
		await storeDays(userId, [
			{
				date,
				fingerprint: day.fingerprint,
				review,
				insightSource: insight.source,
			},
		]);
	} else if (
		context.ai &&
		cachedRow?.insightSource !== "llm" &&
		insightLlm.isLive
	) {
		const insight = await write(review);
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
	const [w, cached, context, feels] = await Promise.all([
		loadReviewWindow(userId, from, to),
		cachedRows(userId, from, to),
		insightContext(userId),
		dayFeels(userId, from, to),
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
			feels.get(d),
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

const running = new Set<string>();

export async function todayBackground(
	userId: string,
	from: string,
	date: string,
	served: Map<string, string>,
	now: Date,
	deliver?: (userId: string) => Promise<void>,
): Promise<void> {
	const key = `${userId}:${date}`;
	if (running.has(key)) return;
	running.add(key);
	try {
		const w = await loadReviewWindow(userId, from, date);
		const [cached, context, feels, hidden] = await Promise.all([
			cachedRows(userId, from, date),
			insightContext(userId),
			dayFeels(userId, from, date),
			hiddenKeys(userId),
		]);
		const changedRows: DayRow[] = [];
		const live = new Map<string, ReturnType<typeof computeDay>>();
		for (let d = from; d <= date; d = addDays(d, 1)) {
			const day = computeDay(w, d, cached.get(d), context, now, feels.get(d));
			live.set(d, day);
			if (!day.hit && day.fingerprint !== served.get(d))
				changedRows.push({
					date: d,
					fingerprint: day.fingerprint,
					review: day.review,
					insightSource: "rules",
				});
		}
		await storeDays(userId, changedRows);
		let changed = changedRows.length > 0;
		if (context.ai && insightLlm.isLive) {
			for (const d of [addDays(date, -1), date]) {
				const day = live.get(d);
				if (!day || d > todayIn(now)) continue;
				const row = cached.get(d);
				if (day.hit && row?.insightSource === "llm") continue;
				const insight = await insightOnce(
					`${userId}|${d}|${day.fingerprint}`,
					() =>
						composeInsight(
							day.review,
							undefined,
							undefined,
							context.habits,
							day.kinds,
							feels.get(d),
							reviewedPurchases({
								...day.input,
								transactions: maskPeople(day.input.transactions, hidden),
							}),
						),
				);
				if (insight.source !== "llm") continue;
				const latest = (await cachedRows(userId, d, d)).get(d);
				if (latest && latest.fingerprint !== day.fingerprint) continue;
				await storeDays(userId, [
					{
						date: d,
						fingerprint: day.fingerprint,
						review: { ...day.review, insight: insight.text },
						insightSource: "llm",
					},
				]);
				changed = true;
			}
		}
		if (changed) refreshLater(userId, deliver);
	} finally {
		running.delete(key);
	}
}

export async function getTodayReview(
	userId: string,
	date: string,
	now: Date = new Date(),
	deps: {
		onBackground?: (p: Promise<void>) => void;
		deliver?: (userId: string) => Promise<void>;
	} = {},
): Promise<ReviewTodayResponse & { hits: number; misses: number }> {
	const from = addDays(date, -(TODAY_RANGE_DAYS - 1));
	const [w, cached, context, feels] = await Promise.all([
		loadStoredWindow(userId, from, date),
		cachedRows(userId, from, date),
		insightContext(userId),
		dayFeels(userId, from, date),
	]);
	const served = new Map<string, string>();
	const misses: DayRow[] = [];
	const range: ReviewRangeItem[] = [];
	const days: TodayResponse[] = [];
	for (let d = from; d <= date; d = addDays(d, 1)) {
		const day = computeDay(w, d, cached.get(d), context, now, feels.get(d));
		const { review, input } = day;
		served.set(d, day.fingerprint);
		if (!day.hit)
			misses.push({
				date: d,
				fingerprint: day.fingerprint,
				review,
				insightSource: "rules",
			});
		range.push({
			date: review.date,
			stage: review.stage,
			score: review.score,
			tier: review.tier,
		});
		if (
			days.length < TODAY_FULL_DAYS &&
			range.length > TODAY_RANGE_DAYS - TODAY_FULL_DAYS
		)
			days.push({
				...review,
				timeline: timelineFor(w, input),
				...settleState(w, input, review, now),
			});
	}
	await storeDays(userId, misses);
	const background = todayBackground(
		userId,
		from,
		date,
		served,
		now,
		deps.deliver,
	).catch((err) => {
		console.warn(
			`today background failed: ${err instanceof Error ? err.name : "error"}`,
		);
	});
	if (deps.onBackground) deps.onBackground(background);
	return {
		date,
		range,
		days,
		hits: range.length - misses.length,
		misses: misses.length,
	};
}
