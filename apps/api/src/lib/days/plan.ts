/**
 * Day plans (#268): read a day's plan, set it, change it, and add events
 * of the user's own. Plain functions, so the routes and Ask Moosa's tools
 * (#262) share them. A plan row is made on the first write; making it
 * snapshots the day's calendar items with their estimates.
 */

import {
	and,
	calendarEvents,
	dayPlans,
	dayTold,
	db,
	eq,
	inArray,
	planItems,
	sql,
	transactions,
} from "@moosa/db";
import type { Budget } from "@moosa/shared";
import {
	type CreateDayEvent,
	type DayPlan,
	type Goal,
	idSchema,
	type Money,
	PLAN_DAYS_AHEAD,
	type PrivacySettings,
} from "@moosa/shared";
import { wallToMs } from "../calendar/time";
import type { SeamDeps } from "../llm-seam";
import { budgetFor } from "../money/budget";
import { hiddenKeys } from "../money/store";
import { localDay, shiftDay } from "../patterns/similar";
import { todayIn } from "../review/dates";
import { loadRawWindow, type RawWindow } from "../review/load";
import { privacySettings } from "../settings";
import {
	type Composed,
	compose,
	dedupeYours,
	planEventsOn,
	type StoredItem,
	type StoredPlan,
	type StoredSuggestion,
	timesOf,
} from "./compose";
import {
	type EventLike,
	estimateFor,
	type History,
	historyFrom,
	noHistory,
	usualDay,
} from "./estimate";
import { intentionOf, suggestionRuleText } from "./plan-rules";
import {
	conclusionFacts,
	conclusionFor,
	planFacts,
	planWords,
	type WordsDeps,
} from "./words";
import { dbWritings } from "./writings";

const TIME_ZONE = "Europe/Budapest";

/** A request that cannot be done, with the status the route answers. */
export class PlanError extends Error {
	override name = "PlanError";
	constructor(
		readonly status: 400 | 404 | 409,
		message: string,
	) {
		super(message);
	}
}

export type PlanDeps = {
	loadRaw: (userId: string, from: string, to: string) => Promise<RawWindow>;
	privacy: (userId: string) => Promise<PrivacySettings>;
	hidden: (userId: string) => Promise<Map<string, string | null>>;
	/**
	 * SEAM (#270): safe to spend from the balance. The balance service is
	 * being built in #270 and is not on main yet; until it is, null, and
	 * the day is measured against the month's budget instead.
	 */
	balance: (userId: string) => Promise<Money | null>;
	budget: (userId: string, now: Date) => Promise<Budget>;
	words: WordsDeps;
	now: () => Date;
};

export const defaultPlanDeps = (seam: SeamDeps = {}): PlanDeps => ({
	loadRaw: loadRawWindow,
	privacy: privacySettings,
	hidden: hiddenKeys,
	balance: async () => null,
	budget: budgetFor,
	words: { store: dbWritings, seam },
	now: () => new Date(),
});

/* ---------------------------- reading ---------------------------- */

/** Which of these events the user added in Moosa. */
export async function yoursAmong(
	userId: string,
	ids: string[],
): Promise<Set<string>> {
	const valid = ids.filter((id) => idSchema.safeParse(id).success);
	if (!valid.length) return new Set();
	const rows = await db
		.select({ id: calendarEvents.id })
		.from(calendarEvents)
		.where(
			and(
				eq(calendarEvents.userId, userId),
				eq(calendarEvents.source, "you"),
				inArray(calendarEvents.id, valid),
			),
		);
	return new Set(rows.map((r) => r.id));
}

/** Raw events with their source, the phone's copy of a Moosa-added event dropped. */
export async function sourcedEvents<T extends EventLike>(
	userId: string,
	events: T[],
): Promise<T[]> {
	const yours = await yoursAmong(
		userId,
		events.map((e) => e.id ?? ""),
	);
	return dedupeYours(
		events.map((e) => ({
			...e,
			source: e.id && yours.has(e.id) ? "you" : "calendar",
		})),
	);
}

/** Stored single-day plans whose day is in [from, to], by day. */
export async function storedPlans(
	userId: string,
	from: string,
	to: string,
): Promise<Map<string, StoredPlan>> {
	const plans = await db
		.select()
		.from(dayPlans)
		.where(
			and(
				eq(dayPlans.userId, userId),
				sql`${dayPlans.from} >= ${from} and ${dayPlans.from} <= ${to} and ${dayPlans.from} = ${dayPlans.to}`,
			),
		);
	if (!plans.length) return new Map();
	const items = await db
		.select()
		.from(planItems)
		.where(
			and(
				eq(planItems.userId, userId),
				inArray(
					planItems.planId,
					plans.map((p) => p.id),
				),
			),
		);
	return new Map(
		plans.map((p) => [
			p.from,
			{
				id: p.id,
				suggestion: (p.suggestion as StoredSuggestion | null) ?? null,
				intentions: p.intentions ?? [],
				rest: p.rest,
				currency: p.currency,
				items: items
					.filter((i) => i.planId === p.id)
					.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
					.map(
						(i): StoredItem => ({
							id: i.id,
							eventId: i.eventId,
							title: i.title,
							startMin: i.startMin,
							endMin: i.endMin,
							estimate: i.estimate as StoredItem["estimate"],
							expected: i.expected,
							active: i.active,
						}),
					),
			},
		]),
	);
}

/** Everything one day's plan is made from. */
type DayContext = {
	date: string;
	today: string;
	h: History;
	events: EventLike[];
	goals: Goal[];
	plan: StoredPlan | null;
	composed: Composed;
};

function checkDate(date: string, today: string, write: boolean) {
	if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date)))
		throw new PlanError(400, "That isn't a date.");
	if (date > shiftDay(today, PLAN_DAYS_AHEAD))
		throw new PlanError(
			400,
			`You can plan up to ${PLAN_DAYS_AHEAD} days ahead.`,
		);
	if (write && date < today)
		throw new PlanError(400, "A day that is over can't be planned.");
}

async function dayContext(
	userId: string,
	date: string,
	deps: PlanDeps,
	write = false,
): Promise<DayContext> {
	const today = todayIn(deps.now());
	checkDate(date, today, write);
	const [raw, plans] = await Promise.all([
		deps.loadRaw(userId, date, date),
		storedPlans(userId, date, date),
	]);
	const events = await sourcedEvents(userId, raw.events);
	const h = historyFrom({ transactions: raw.transactions, events });
	const plan = plans.get(date) ?? null;
	const composed = compose({ date, today, h, events, plan, goals: raw.goals });
	return { date, today, h, events, goals: raw.goals, plan, composed };
}

async function roomFor(
	userId: string,
	c: DayContext,
	deps: PlanDeps,
): Promise<DayPlan["room"]> {
	if (c.date < c.today) return null;
	const balance = await deps.balance(userId).catch(() => null);
	if (balance) return { kind: "balance", amount: balance };
	const b = await deps.budget(userId, deps.now()).catch(() => null);
	if (!b?.monthly) return null;
	const left =
		Number(b.monthly.amount) -
		(b.spent && b.spent.currency === b.monthly.currency
			? Number(b.spent.amount)
			: 0);
	const perDay = Math.max(0, left) / Math.max(1, b.daysLeft);
	const amount =
		b.monthly.currency === "HUF"
			? Math.round(perDay / 100) * 100
			: Math.round(perDay * 100) / 100;
	return {
		kind: "budget",
		amount: { amount: String(amount), currency: b.monthly.currency },
	};
}

async function toldOn(userId: string, date: string) {
	const rows = await db
		.select({ id: dayTold.id, words: dayTold.words })
		.from(dayTold)
		.where(and(eq(dayTold.userId, userId), eq(dayTold.date, date)))
		.orderBy(dayTold.createdAt)
		.catch(() => {
			console.warn("[days] told lines not read");
			return [];
		});
	return rows;
}

/** One day's plan as the app shows it: words, room, conclusion and told lines. */
export async function readDayPlan(
	userId: string,
	date: string,
	deps: PlanDeps = defaultPlanDeps(),
): Promise<DayPlan> {
	const c = await dayContext(userId, date, deps);
	return present(userId, c, deps);
}

async function present(
	userId: string,
	c: DayContext,
	deps: PlanDeps,
): Promise<DayPlan> {
	const { composed } = c;
	const [privacy, hidden] = await Promise.all([
		deps.privacy(userId),
		deps.hidden(userId).catch(() => new Map<string, string | null>()),
	]);
	const goalWords = new Map(c.goals.map((g) => [g.id, g.originalWords]));
	const dayPurchases = [...(c.h.byDate.get(c.date) ?? [])].sort(
		(a, b) => b.amount - a.amount,
	);
	const cFacts = conclusionFacts(composed, {
		usualDay: usualDay(c.h, c.date),
		privacy,
		hidden,
		purchases: dayPurchases,
		eventLabels: planEventsOn(c.events, c.date).map((e) => ({
			title: e.title,
			eventId: e.id ?? null,
			...timesOf(e),
		})),
		goalWords,
	});
	const [words, conclusion, room, told] = await Promise.all([
		planWords(
			userId,
			c.date,
			planFacts(composed, privacy, hidden, goalWords),
			deps.words,
		),
		cFacts
			? conclusionFor(userId, c.date, cFacts, deps.words)
			: Promise.resolve(null),
		roomFor(userId, c, deps),
		toldOn(userId, c.date),
	]);
	const plan = composed.plan;
	const open = composed.open;
	return {
		...plan,
		items: plan.items.map((i, n) => ({
			...i,
			estimate: { ...i.estimate, line: words.lines[n] ?? i.estimate.line },
		})),
		suggestion: open
			? {
					...open,
					text: words.suggestion ?? suggestionRuleText(open, plan.items),
					answer: null,
				}
			: plan.suggestion,
		room,
		conclusion,
		told,
	};
}

/* ---------------------------- writing ---------------------------- */

/** The day's plan row, made (with its snapshot) when there is none yet. */
async function ensurePlan(userId: string, c: DayContext): Promise<string> {
	if (c.plan) return c.plan.id;
	const live = c.composed.plan.items.filter((i) => i.eventId !== null);
	const made = await db.transaction(async (tx) => {
		const [row] = await tx
			.insert(dayPlans)
			.values({
				userId,
				from: c.date,
				to: c.date,
				rest: c.composed.plan.rest.amount,
				currency: c.composed.currency,
			})
			.onConflictDoNothing()
			.returning({ id: dayPlans.id });
		if (!row) return null;
		if (live.length)
			await tx.insert(planItems).values(
				live.map((i) => ({
					planId: row.id,
					userId,
					eventId: i.eventId,
					title: i.title,
					startMin: i.startMin,
					endMin: i.endMin,
					estimate: i.estimate,
				})),
			);
		return row.id;
	});
	if (made) return made;
	// Made at the same time by another request.
	const [existing] = await db
		.select({ id: dayPlans.id })
		.from(dayPlans)
		.where(
			and(
				eq(dayPlans.userId, userId),
				eq(dayPlans.from, c.date),
				eq(dayPlans.to, c.date),
			),
		);
	if (!existing) throw new Error("plan not made");
	return existing.id;
}

/** The stored item behind `id` (making the plan, or the item, for an `event:` id). */
async function resolveItem(
	userId: string,
	c: DayContext,
	id: string,
): Promise<{ planId: string; itemId: string; eventId: string | null }> {
	if (id.startsWith("event:")) {
		const eventId = id.slice("event:".length);
		const event = planEventsOn(c.events, c.date).find((e) => e.id === eventId);
		if (!event) throw new PlanError(404, "That item isn't on this day.");
		const planId = await ensurePlan(userId, c);
		const [held] = await db
			.select({ id: planItems.id })
			.from(planItems)
			.where(and(eq(planItems.planId, planId), eq(planItems.eventId, eventId)));
		if (held) return { planId, itemId: held.id, eventId };
		const { startMin, endMin } = timesOf(event);
		const [made] = await db
			.insert(planItems)
			.values({
				planId,
				userId,
				eventId,
				title: event.title,
				startMin,
				endMin,
				estimate: estimateFor(c.h, {
					title: event.title,
					date: c.date,
					startMin,
				}).estimate,
			})
			.returning({ id: planItems.id });
		if (!made) throw new Error("item not made");
		return { planId, itemId: made.id, eventId };
	}
	const item = c.plan?.items.find((i) => i.id === id);
	if (!c.plan || !item)
		throw new PlanError(404, "That item isn't on this day.");
	return { planId: c.plan.id, itemId: item.id, eventId: item.eventId };
}

const touch = (planId: string) =>
	db
		.update(dayPlans)
		.set({ updatedAt: new Date() })
		.where(eq(dayPlans.id, planId));

/** Sets the day's plan as it stands (idempotent). */
export async function setDayPlan(
	userId: string,
	date: string,
	deps: PlanDeps = defaultPlanDeps(),
): Promise<DayPlan> {
	const c = await dayContext(userId, date, deps, true);
	await ensurePlan(userId, c);
	return readDayPlan(userId, date, deps);
}

/** The user's own figure for an item; null gives it back to Moosa's usual. */
export async function setPlanItem(
	userId: string,
	date: string,
	itemId: string,
	expected: number | null,
	deps: PlanDeps = defaultPlanDeps(),
): Promise<DayPlan> {
	const c = await dayContext(userId, date, deps, true);
	const it = await resolveItem(userId, c, itemId);
	await db
		.update(planItems)
		.set({ expected: expected === null ? null : String(expected) })
		.where(and(eq(planItems.id, it.itemId), eq(planItems.userId, userId)));
	await touch(it.planId);
	return readDayPlan(userId, date, deps);
}

/**
 * Takes an item off the plan. An event the user added in Moosa is deleted
 * with it; a calendar event's item is kept inactive, so it is not added
 * back; a spend is deleted.
 */
export async function removePlanItem(
	userId: string,
	date: string,
	itemId: string,
	deps: PlanDeps = defaultPlanDeps(),
): Promise<DayPlan> {
	const c = await dayContext(userId, date, deps, true);
	const it = await resolveItem(userId, c, itemId);
	const yours =
		it.eventId !== null &&
		c.events.some((e) => e.id === it.eventId && e.source === "you");
	if (yours) await deleteDayEvent(userId, it.eventId as string);
	else if (it.eventId)
		await db
			.update(planItems)
			.set({ active: false })
			.where(and(eq(planItems.id, it.itemId), eq(planItems.userId, userId)));
	else
		await db
			.delete(planItems)
			.where(and(eq(planItems.id, it.itemId), eq(planItems.userId, userId)));
	await touch(it.planId);
	return readDayPlan(userId, date, deps);
}

/** A spend with no time ("Lunch out") at the user's own figure. */
export async function addPlanSpend(
	userId: string,
	date: string,
	input: { title: string; expected: number },
	deps: PlanDeps = defaultPlanDeps(),
): Promise<DayPlan> {
	const c = await dayContext(userId, date, deps, true);
	const planId = await ensurePlan(userId, c);
	await db.insert(planItems).values({
		planId,
		userId,
		eventId: null,
		title: input.title.trim(),
		startMin: null,
		endMin: null,
		estimate: noHistory(),
		expected: String(input.expected),
	});
	await touch(planId);
	return readDayPlan(userId, date, deps);
}

/**
 * "Do it" or "Skip" on the day's suggestion, asked once per plan. "Do it"
 * applies it: "lower" sets the item's figure, "add" puts a spend on the
 * plan and takes what it saves off the rest of the day; the line is kept
 * in `intentions`.
 */
export async function answerSuggestion(
	userId: string,
	date: string,
	input: { id: string; answer: "accepted" | "skipped" },
	deps: PlanDeps = defaultPlanDeps(),
): Promise<DayPlan> {
	const c = await dayContext(userId, date, deps, true);
	const open = c.composed.open;
	if (!open || open.id !== input.id)
		throw new PlanError(409, "That suggestion has changed. Have a look again.");
	const shown = await present(userId, c, deps);
	const text =
		shown.suggestion?.text ?? suggestionRuleText(open, c.composed.plan.items);
	const planId = await ensurePlan(userId, c);
	let core = open;
	let rest = Number(c.composed.plan.rest.amount);
	const intentions = [...c.composed.plan.intentions];
	if (input.answer === "accepted") {
		if (open.action.type === "lower") {
			const it = await resolveItem(
				userId,
				{
					...c,
					plan: (await storedPlans(userId, date, date)).get(date) ?? null,
				},
				open.action.itemId,
			);
			await db
				.update(planItems)
				.set({ expected: open.action.to.amount })
				.where(and(eq(planItems.id, it.itemId), eq(planItems.userId, userId)));
			core = { ...open, action: { ...open.action, itemId: it.itemId } };
		} else {
			await db.insert(planItems).values({
				planId,
				userId,
				eventId: null,
				title: open.action.title,
				startMin: null,
				endMin: null,
				estimate: noHistory(),
				expected: open.action.amount.amount,
			});
			rest = Math.max(0, rest - Number(open.saves.amount));
		}
		intentions.push(intentionOf(open, c.composed.plan.items));
	}
	const kept: StoredSuggestion = {
		id: open.id,
		answer: input.answer,
		core,
		text,
	};
	await db
		.update(dayPlans)
		.set({
			suggestion: kept,
			intentions,
			rest: String(rest),
			updatedAt: new Date(),
		})
		.where(and(eq(dayPlans.id, planId), eq(dayPlans.userId, userId)));
	return readDayPlan(userId, date, deps);
}

/** Local `date` at `min` minutes after its midnight (past 1440 is a later day). */
export function localAt(date: string, min: number): Date {
	const day = shiftDay(date, Math.floor(min / 1440));
	const m = ((min % 1440) + 1440) % 1440;
	const [y, mo, d] = day.split("-").map(Number) as [number, number, number];
	return new Date(
		wallToMs(
			{ y, m: mo, d, h: Math.floor(m / 60), mi: m % 60, s: 0 },
			TIME_ZONE,
		),
	);
}

/**
 * An event the user adds in Moosa: kept in `calendar_events` (source
 * "you") so the score, patterns and Ask Moosa read it like any other. On
 * today or a day ahead it also goes on the plan, at the user's figure when
 * given.
 */
export async function addDayEvent(
	userId: string,
	input: CreateDayEvent,
	deps: PlanDeps = defaultPlanDeps(),
): Promise<{ id: string }> {
	const today = todayIn(deps.now());
	checkDate(input.date, today, false);
	const timed = input.startMin !== null && input.endMin !== null;
	const [row] = await db
		.insert(calendarEvents)
		.values({
			userId,
			kind: timed ? "class" : "all_day",
			title: input.title.trim(),
			startsAt: localAt(input.date, timed ? (input.startMin as number) : 0),
			endsAt: timed
				? localAt(input.date, input.endMin as number)
				: localAt(input.date, 1440),
			source: "you",
		})
		.returning({ id: calendarEvents.id });
	if (!row) throw new Error("event not made");
	if (input.date >= today) {
		const c = await dayContext(userId, input.date, deps, true);
		const it = await resolveItem(userId, c, `event:${row.id}`);
		if (input.expected !== undefined && input.expected !== null)
			await db
				.update(planItems)
				.set({ expected: String(input.expected) })
				.where(and(eq(planItems.id, it.itemId), eq(planItems.userId, userId)));
		await touch(it.planId);
	}
	return { id: row.id };
}

/** Deletes an event the user added in Moosa (and its plan item); false when there is none. */
export async function deleteDayEvent(
	userId: string,
	eventId: string,
): Promise<boolean> {
	if (!idSchema.safeParse(eventId).success) return false;
	return db.transaction(async (tx) => {
		const [own] = await tx
			.select({ id: calendarEvents.id })
			.from(calendarEvents)
			.where(
				and(
					eq(calendarEvents.id, eventId),
					eq(calendarEvents.userId, userId),
					eq(calendarEvents.source, "you"),
				),
			);
		if (!own) return false;
		await tx
			.delete(planItems)
			.where(and(eq(planItems.eventId, eventId), eq(planItems.userId, userId)));
		await tx
			.delete(calendarEvents)
			.where(
				and(eq(calendarEvents.id, eventId), eq(calendarEvents.userId, userId)),
			);
		return true;
	});
}

/** The first day with any calendar event or purchase, ever. */
export async function firstDayOf(userId: string): Promise<string | null> {
	const [cal] = await db
		.select({ lo: sql<string | null>`min(${calendarEvents.startsAt})` })
		.from(calendarEvents)
		.where(eq(calendarEvents.userId, userId));
	const [tx] = await db
		.select({ lo: sql<string | null>`min(${transactions.occurredAt})` })
		.from(transactions)
		.where(
			and(eq(transactions.userId, userId), sql`${transactions.amount} > 0`),
		);
	const days = [cal?.lo, tx?.lo]
		.filter((x): x is string => !!x)
		.map((x) => localDay(new Date(x)))
		.sort();
	return days[0] ?? null;
}
