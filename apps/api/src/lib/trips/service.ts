/**
 * Trips and buckets (#269): the database side. The rules are in
 * `forecast.ts` and `rules.ts`; this reads and writes, and puts a trip
 * together for the app. Moosa never moves money: a bucket is a saving goal
 * Moosa counts, and "I put some aside" is the user's word for it.
 */

import {
	and,
	db,
	eq,
	goals,
	inArray,
	or,
	paymentGroups,
	paymentPurposes,
	sql,
	transactionFlags,
	transactions,
	tripMatches,
	trips,
} from "@moosa/db";
import {
	type CreateTrip,
	type Trip,
	type TripActual,
	type TripLine,
	type TripLineKey,
	type TripSummary,
	tripLineSchema,
} from "@moosa/shared";
import { z } from "zod";
import { toCents } from "../balance/math";
import { safeToSpend } from "../balance/safe";
import { loadSaving, savingFor } from "../categorise/savings";
import { historyFrom, usualDay } from "../days/estimate";
import { peopleNames } from "../days/people";
import { toWire } from "../goals";
import { localDay } from "../import/values";
import type { SeamDeps } from "../llm-seam";
import { ownNotes, purposeOf, setPurpose } from "../money/payments";
import { loadRawWindow } from "../review/load";
import { privacySettings } from "../settings";
import {
	actualsOf,
	forecastLines,
	forecastTotal,
	learnedLine,
	ratiosFrom,
	spanOf,
} from "./forecast";
import { kindOf } from "./kind";
import {
	addDaysTo,
	bucketPace,
	dayGap,
	type Matched,
	matchTrip,
	offerPerDay,
	type Purchase,
	perDayOf,
	phaseOf,
	setAsideCents,
} from "./rules";

export class TripError extends Error {
	constructor(
		public status: 400 | 404 | 409,
		message: string,
	) {
		super(message);
	}
}

type Row = typeof trips.$inferSelect;

const linesOf = (row: Row): TripLine[] =>
	z.array(tripLineSchema).catch([]).parse(row.lines);

/** Trips ended this long ago still show, with forecast against actual. */
const ENDED_SHOWN_DAYS = 45;
/** The upcoming trips listed. */
const LIST_MAX = 5;

async function mine(userId: string, id: string): Promise<Row> {
	const row = await db.query.trips.findFirst({
		where: and(eq(trips.id, id), eq(trips.userId, userId)),
	});
	if (!row) throw new TripError(404, "This trip is gone.");
	return row;
}

/** The user's purchases from 60 days before a trip to its last day. */
async function purchasesAround(
	userId: string,
	from: string,
	to: string,
	currency: string,
	/** Purchases said to be part of the trip: loaded at any date. */
	alsoIds: readonly string[] = [],
): Promise<Purchase[]> {
	const lo = new Date(`${addDaysTo(from, -61)}T00:00:00Z`);
	const hi = new Date(`${addDaysTo(to, 2)}T00:00:00Z`);
	const rows = await db
		.select({
			id: transactions.id,
			amount: transactions.amount,
			currency: transactions.currency,
			merchantRaw: transactions.merchantRaw,
			merchantName: transactions.merchantName,
			category: transactions.category,
			occurredAt: transactions.occurredAt,
			fixedCost: transactionFlags.fixedCost,
		})
		.from(transactions)
		.leftJoin(
			transactionFlags,
			eq(transactionFlags.transactionId, transactions.id),
		)
		.where(
			and(
				eq(transactions.userId, userId),
				or(
					and(
						sql`${transactions.occurredAt} >= ${lo}`,
						sql`${transactions.occurredAt} <= ${hi}`,
					),
					alsoIds.length ? inArray(transactions.id, [...alsoIds]) : undefined,
				),
			),
		);
	const notes = await ownNotes(userId);
	return rows
		.filter((r) => Number(r.amount) > 0 && r.currency === currency)
		.map((r) => ({
			id: r.id,
			// The user's own words for a payment read best ("Balaton house, my share").
			title: notes.get(r.id) ?? r.merchantName ?? r.merchantRaw,
			amount: Math.round(Number(r.amount)),
			category: r.category,
			day: localDay(r.occurredAt),
			occurredAt: r.occurredAt.toISOString(),
			fixedCost: r.fixedCost === true,
		}));
}

/**
 * The user's answers for this trip. A purchase they put in the trip's
 * payment group (#234), at any date, counts as "in" unless they said
 * "Not the trip" here.
 */
async function answersOf(row: Row): Promise<Map<string, "in" | "out">> {
	const [rows, grouped] = await Promise.all([
		db
			.select({ tx: tripMatches.transactionId, answer: tripMatches.answer })
			.from(tripMatches)
			.where(eq(tripMatches.tripId, row.id)),
		row.groupId
			? db
					.select({ tx: paymentPurposes.transactionId })
					.from(paymentPurposes)
					.where(
						and(
							eq(paymentPurposes.userId, row.userId),
							eq(paymentPurposes.groupId, row.groupId),
						),
					)
			: Promise.resolve([]),
	]);
	const answers = new Map<string, "in" | "out">();
	for (const g of grouped) if (g.tx) answers.set(g.tx, "in");
	for (const r of rows) answers.set(r.tx, r.answer);
	return answers;
}

async function matchedOf(
	row: Row,
): Promise<{ purchases: Matched[]; asks: Matched[] }> {
	const lines = linesOf(row);
	const [answers, others] = await Promise.all([
		answersOf(row),
		otherTrips(row),
	]);
	const said = [...answers].flatMap(([id, a]) => (a === "in" ? [id] : []));
	const purchases = await purchasesAround(
		row.userId,
		row.from,
		row.to,
		row.currency,
		said,
	);
	return matchTrip({
		from: row.from,
		to: row.to,
		keys: lines.map((l) => l.key),
		currency: row.currency,
		purchases,
		answers,
		others,
	});
}

/** The user's other trips, so a booking for one is never asked about for another. */
async function otherTrips(row: Row) {
	const [spans, taken, grouped] = await Promise.all([
		db
			.select({ from: trips.from, to: trips.to })
			.from(trips)
			.where(and(eq(trips.userId, row.userId), sql`${trips.id} <> ${row.id}`)),
		db
			.select({ tx: tripMatches.transactionId })
			.from(tripMatches)
			.where(
				and(
					eq(tripMatches.userId, row.userId),
					eq(tripMatches.answer, "in"),
					sql`${tripMatches.tripId} <> ${row.id}`,
				),
			),
		// Purchases in another trip's payment group (#234).
		db
			.select({ tx: paymentPurposes.transactionId })
			.from(paymentPurposes)
			.innerJoin(trips, eq(trips.groupId, paymentPurposes.groupId))
			.where(
				and(
					eq(paymentPurposes.userId, row.userId),
					sql`${trips.id} <> ${row.id}`,
				),
			),
	]);
	const ids = [...taken, ...grouped].flatMap((t) => (t.tx ? [t.tx] : []));
	return { spans, taken: new Set(ids) };
}

/** What the bucket's goal counts: the user's put-asides plus savings moves for it. */
async function putAsideOf(row: Row, today: string): Promise<number> {
	const own = row.asides.reduce((s, a) => s + a.amount, 0);
	if (!row.goalId) return own;
	const [w, goalRows] = await Promise.all([
		loadSaving(row.userId).catch(() => null),
		db.select().from(goals).where(eq(goals.userId, row.userId)),
	]);
	if (!w) return own;
	const list = goalRows.flatMap((g) => {
		const parsed = toWire(g);
		return parsed.success ? [parsed.data] : [];
	});
	// Only moves the user mapped to this goal count: a lone goal takes every move.
	const moves = savingFor(list, w, today)[row.goalId];
	const mapped = [...w.goalOf.values()].includes(row.goalId);
	return own + (moves && mapped ? Math.round(Number(moves.saved)) : 0);
}

async function bucketOf(
	row: Row,
	today: string,
): Promise<TripSummary["bucket"]> {
	if (!row.goalId) return null;
	const goal = await db.query.goals.findFirst({
		where: and(eq(goals.id, row.goalId), eq(goals.userId, row.userId)),
	});
	if (!goal) return null;
	const details = goal.details as { target?: { amount: string } };
	const target = Math.round(Number(details.target?.amount ?? 0));
	const putAside = await putAsideOf(row, today);
	const pace = bucketPace({
		target,
		putAside,
		today,
		started: localDay(goal.createdAt),
		from: row.from,
		currency: row.currency,
	});
	return { goalId: goal.id, target, putAside, ...pace };
}

async function summaryOf(
	row: Row,
	today: string,
	matched?: Matched[],
): Promise<TripSummary> {
	const lines = linesOf(row);
	const phase = phaseOf(today, row.from, row.to);
	const spentOn =
		phase === "ahead" && !matched
			? []
			: (matched ?? (await matchedOf(row)).purchases);
	const { days, nights } = spanOf(row.from, row.to);
	return {
		id: row.id,
		title: row.title,
		kind: z
			.enum(["ski", "city", "beach", "festival", "other"])
			.catch("other")
			.parse(row.kind),
		from: row.from,
		to: row.to,
		days,
		nights,
		currency: row.currency,
		phase,
		daysAway: Math.max(0, dayGap(today, row.from)),
		forecast: forecastTotal(lines),
		spent: spentOn.reduce((s, p) => s + p.amount, 0),
		bucket: await bucketOf(row, today),
	};
}

/** What the trip does to safe to spend per day, and to the other saving goals. */
async function monthOf(
	row: Row,
	summary: TripSummary,
	now: Date,
	today: string,
): Promise<Trip["month"]> {
	if (summary.phase !== "ahead") return null;
	const safe = await safeToSpend(row.userId, now);
	if (!safe.left || safe.left.currency !== row.currency) return null;
	const left = toCents(safe.left.amount);
	const untilDay = safe.until.slice(0, 10);
	const target = summary.bucket?.target ?? summary.forecast;
	const share = setAsideCents(toCents(target), today, row.from, safe.days);
	// With a bucket, safe to spend counts it already; without, it would.
	const before = summary.bucket ? left + share : left;
	const after = summary.bucket ? left : left - share;
	const saveGoals = await db.query.goals.findMany({
		where: and(eq(goals.userId, row.userId), eq(goals.type, "save_toward")),
	});
	return {
		before: perDayOf(before, safe.days),
		after: perDayOf(after, safe.days),
		until: safe.until,
		untilPayday: safe.untilPayday && untilDay > today,
		// Saving goals are set aside before safe to spend: they keep their
		// pace while what is left stays above zero.
		goals: saveGoals
			.filter((g) => g.id !== row.goalId)
			.map((g) => ({ id: g.id, words: g.originalWords, onTrack: after >= 0 })),
	};
}

/** Matched purchases join the trip's payment group (#234), unless already in one. */
async function syncGroup(row: Row, matched: Matched[]) {
	if (!row.groupId) return;
	for (const p of matched) {
		const purpose = await purposeOf(row.userId, "out", p.id).catch(() => null);
		if (purpose?.group) continue;
		await setPurpose(row.userId, "out", p.id, { group: row.title }).catch(
			() => null,
		);
	}
}

export async function readTrip(
	userId: string,
	id: string,
	now = new Date(),
): Promise<Trip> {
	const row = await mine(userId, id);
	const today = localDay(now);
	const lines = linesOf(row);
	const { purchases, asks } = await matchedOf(row);
	const phase = phaseOf(today, row.from, row.to);
	const counted =
		phase === "ahead" ? purchases.filter((p) => !p.auto) : purchases;
	const summary = await summaryOf(row, today, counted);
	await syncGroup(row, counted);
	const actual: TripActual[] | null =
		phase === "ahead" ? null : actualsOf(lines, counted);
	return {
		...summary,
		lines,
		month: await monthOf(row, summary, now, today),
		bucketOffer:
			summary.bucket || phase !== "ahead"
				? null
				: (() => {
						const perDay = offerPerDay(
							summary.forecast,
							today,
							row.from,
							row.currency,
						);
						return perDay ? { perDay } : null;
					})(),
		purchases: counted.map(wire),
		asks: phase === "after" ? [] : asks.map(wire),
		actual,
		learned:
			phase === "after" && actual ? learnedLine(actual, row.currency) : null,
	};
}

const wire = (p: Matched) => ({
	id: p.id,
	title: p.title,
	amount: p.amount,
	occurredAt: p.occurredAt,
	line: p.line,
	auto: p.auto,
});

export async function listTrips(
	userId: string,
	now = new Date(),
): Promise<TripSummary[]> {
	const today = localDay(now);
	const rows = await db
		.select()
		.from(trips)
		.where(
			and(
				eq(trips.userId, userId),
				sql`${trips.to} >= ${addDaysTo(today, -ENDED_SHOWN_DAYS)}`,
			),
		)
		.orderBy(trips.from);
	const coming = rows.filter((r) => r.to >= today).slice(0, LIST_MAX);
	const ended = rows
		.filter((r) => r.to < today)
		.reverse()
		.slice(0, 2);
	return Promise.all([...coming, ...ended].map((r) => summaryOf(r, today)));
}

/** Past trips' forecast against actual, for the next forecast to learn from. */
async function pastActuals(userId: string, today: string) {
	const rows = await db
		.select()
		.from(trips)
		.where(and(eq(trips.userId, userId), sql`${trips.to} < ${today}`))
		.orderBy(sql`${trips.to} desc`)
		.limit(5);
	return Promise.all(
		rows.map(async (r) => {
			const lines = linesOf(r);
			const { purchases } = await matchedOf(r);
			return { lines, actual: actualsOf(lines, purchases) };
		}),
	);
}

async function usualDayOf(
	userId: string,
	today: string,
): Promise<{ day: number | null; currency: string }> {
	const raw = await loadRawWindow(userId, today, today);
	const h = historyFrom({ transactions: raw.transactions, events: [] });
	return { day: usualDay(h, today), currency: h.currency };
}

/** Find the trip's payment group by name, or make it. */
async function groupFor(userId: string, name: string): Promise<string> {
	const find = () =>
		db
			.select({ id: paymentGroups.id })
			.from(paymentGroups)
			.where(
				and(
					eq(paymentGroups.userId, userId),
					sql`lower(${paymentGroups.name}) = lower(${name})`,
				),
			);
	const [found] = await find();
	if (found) return found.id;
	await db.insert(paymentGroups).values({ userId, name }).onConflictDoNothing();
	const [made] = await find();
	return made?.id as string;
}

export async function createTrip(
	userId: string,
	input: CreateTrip,
	now = new Date(),
	deps: SeamDeps = {},
): Promise<Trip> {
	const today = localDay(now);
	if (input.to < today)
		throw new TripError(400, "This trip is over. Pick dates still to come.");
	const title = input.title.replace(/\s+/g, " ").trim();
	const [settings, names, usual, past] = await Promise.all([
		privacySettings(userId),
		peopleNames(userId),
		usualDayOf(userId, today),
		pastActuals(userId, today),
	]);
	const kind = await kindOf(
		title,
		{ aiAllowed: settings.aiUsesCalendar, names },
		deps,
	);
	const currency = usual.currency || "HUF";
	const lines = forecastLines({
		kind,
		from: input.from,
		to: input.to,
		currency,
		usualDay: usual.day,
		ratios: ratiosFrom(past),
	});
	const groupId = await groupFor(userId, title);
	const [row] = await db
		.insert(trips)
		.values({
			userId,
			title,
			kind,
			from: input.from,
			to: input.to,
			currency,
			lines,
			groupId,
		})
		.returning();
	return readTrip(userId, (row as Row).id, now);
}

export async function setLine(
	userId: string,
	id: string,
	key: TripLineKey,
	amount: number,
	now = new Date(),
): Promise<Trip> {
	const row = await mine(userId, id);
	const lines = linesOf(row);
	if (!lines.some((l) => l.key === key))
		throw new TripError(404, "This line is gone.");
	const next = lines.map((l) =>
		l.key === key ? { ...l, amount, basis: null, edited: true } : l,
	);
	await db
		.update(trips)
		.set({ lines: next, updatedAt: new Date() })
		.where(eq(trips.id, id));
	// The bucket follows the forecast until the trip starts.
	if (row.goalId && localDay(now) < row.from)
		await writeGoal({ ...row, lines: next });
	return readTrip(userId, id, now);
}

const goalWords = (row: Row) => {
	const fmt = (d: string) =>
		new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", {
			day: "numeric",
			month: "short",
			timeZone: "UTC",
		});
	return row.from === row.to
		? `${row.title}, ${fmt(row.from)}`
		: `${row.title}, ${fmt(row.from)} – ${fmt(row.to)}`;
};

/** The bucket's goal: save toward the forecast by the first day. */
async function writeGoal(row: Row) {
	const target = forecastTotal(linesOf(row));
	const details = {
		target: { amount: String(target), currency: row.currency },
		by: row.from,
	};
	if (row.goalId) {
		await db
			.update(goals)
			.set({ originalWords: goalWords(row), details })
			.where(and(eq(goals.id, row.goalId), eq(goals.userId, row.userId)));
		return row.goalId;
	}
	const [goal] = await db
		.insert(goals)
		.values({
			userId: row.userId,
			type: "save_toward",
			originalWords: goalWords(row),
			details,
		})
		.returning({ id: goals.id });
	return (goal as { id: string }).id;
}

export async function startBucket(
	userId: string,
	id: string,
	now = new Date(),
): Promise<Trip> {
	const row = await mine(userId, id);
	if (localDay(now) >= row.from)
		throw new TripError(
			409,
			"The trip has started, so there is nothing left to save toward.",
		);
	if (!row.goalId) {
		const goalId = await writeGoal(row);
		await db
			.update(trips)
			.set({ goalId, updatedAt: new Date() })
			.where(eq(trips.id, id));
	}
	return readTrip(userId, id, now);
}

export async function putAside(
	userId: string,
	id: string,
	amount: number,
	now = new Date(),
): Promise<Trip> {
	const row = await mine(userId, id);
	if (!row.goalId) throw new TripError(409, "Start the bucket first.");
	await db
		.update(trips)
		.set({
			asides: [...row.asides, { date: localDay(now), amount }],
			updatedAt: new Date(),
		})
		.where(eq(trips.id, id));
	return readTrip(userId, id, now);
}

export async function answerMatch(
	userId: string,
	id: string,
	transactionId: string,
	answer: "in" | "out",
	now = new Date(),
): Promise<Trip> {
	const row = await mine(userId, id);
	const tx = await db.query.transactions.findFirst({
		where: and(
			eq(transactions.id, transactionId),
			eq(transactions.userId, userId),
		),
		columns: { id: true },
	});
	if (!tx) throw new TripError(404, "This purchase is gone.");
	await db
		.insert(tripMatches)
		.values({ tripId: id, userId, transactionId, answer })
		.onConflictDoUpdate({
			target: [tripMatches.tripId, tripMatches.transactionId],
			set: { answer },
		});
	if (answer === "out") {
		const purpose = await purposeOf(userId, "out", transactionId).catch(
			() => null,
		);
		if (
			purpose?.group &&
			purpose.group.toLowerCase() === row.title.toLowerCase()
		)
			await setPurpose(userId, "out", transactionId, { group: null }).catch(
				() => null,
			);
	}
	return readTrip(userId, id, now);
}

/** The trip goes, and its bucket goal with it; its purchases stay as they are. */
export async function removeTrip(userId: string, id: string): Promise<void> {
	const row = await mine(userId, id);
	await db.delete(trips).where(eq(trips.id, id));
	if (row.goalId)
		await db
			.delete(goals)
			.where(and(eq(goals.id, row.goalId), eq(goals.userId, userId)));
}
