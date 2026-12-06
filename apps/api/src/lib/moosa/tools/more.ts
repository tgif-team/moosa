import { and, db, desc, eq, insightCommitments, sql } from "@moosa/db";
import {
	createTripSchema,
	DAY_EVENT_TITLE_MAX,
	TRIP_AMOUNT_MAX,
	TRIP_TITLE_MAX,
	type TripSummary,
	tripLineKeySchema,
} from "@moosa/shared";
import { z } from "zod";
import { safeToSpend } from "../../balance/safe";
import { balanceForAi } from "../../balance/store";
import { commitmentLines } from "../../commitments/service";
import { maskNames, peopleNames } from "../../days/people";
import { PlanError, readDayPlan } from "../../days/plan";
import { formatMoney } from "../../money";
import { numbersIn } from "../../review/insight";
import { addDays } from "../../score/util";
import { listTrips, readTrip, TripError } from "../../trips/service";
import { WHICH_PURCHASE } from "../act";
import { bucketCard, clock, dayWords, spanWords } from "../actions-more";
import { shortAmounts } from "../ask";
import type { ReadTool, ToolCtx, WriteResult, WriteTool } from "./types";

const STEP_DAYS = 14;
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const HHMM = /^([01]?\d|2[0-3]):([0-5]\d)$/;

export const WHICH_TRIP = "Which trip do you mean?";
export const NO_STEP = "I don't see a step you said you'd try lately.";
export const HOW_MUCH = "How much is it? Tell me the amount.";
const CALENDAR_OFF =
	'The user turned off "Let the AI read your calendar" in Settings, so this can\'t be read. Tell them that.';

const stepRows = (userId: string, today: string) =>
	db
		.select({
			id: insightCommitments.id,
			answer: insightCommitments.answer,
			step: insightCommitments.step,
			text: insightCommitments.text,
			forDate: insightCommitments.forDate,
			outcome: insightCommitments.outcome,
			reason: insightCommitments.reason,
		})
		.from(insightCommitments)
		.where(
			and(
				eq(insightCommitments.userId, userId),
				sql`${insightCommitments.sourceDate} >= ${addDays(today, -STEP_DAYS)}`,
			),
		)
		.orderBy(desc(insightCommitments.sourceDate));

export type MoreDeps = {
	steps: typeof stepRows;
	balance: typeof balanceForAi;
	safe: typeof safeToSpend;
	plan: (userId: string, date: string) => ReturnType<typeof readDayPlan>;
	trips: typeof listTrips;
	trip: typeof readTrip;
	people: typeof peopleNames;
};

const defaults: MoreDeps = {
	steps: stepRows,
	balance: balanceForAi,
	safe: safeToSpend,
	plan: (userId, date) => readDayPlan(userId, date),
	trips: listTrips,
	trip: readTrip,
	people: peopleNames,
};

const fold = (s: string) =>
	s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

const toldAmount = (ctx: ToolCtx, raw: number | string): number | null => {
	const n = Number(numbersIn(String(raw))[0] ?? shortAmounts(String(raw))[0]);
	const told = `${ctx.earlier ?? ""} ${ctx.question}`;
	return Number.isFinite(n) &&
		[...numbersIn(told), ...shortAmounts(told)].some(
			(x) => Math.round(Number(x)) === Math.round(n),
		)
		? n
		: null;
};

function tripNamed<T extends { title: string }>(
	list: T[],
	names: readonly string[],
	said: string,
): T | null {
	const want = fold(said);
	if (!want) return null;
	const hits = list.filter((t) =>
		[t.title, maskNames(t.title, names)].some((title) => {
			const have = fold(title);
			return have.includes(want) || want.includes(have);
		}),
	);
	return hits.length === 1 ? (hits[0] as T) : null;
}

const summaryOut = (t: TripSummary, names: readonly string[]) => ({
	title: maskNames(t.title, names),
	when: spanWords(t.from, t.to),
	firstDay: t.from,
	lastDay: t.to,
	days: t.days,
	phase: t.phase,
	daysAway: t.daysAway,
	forecast: t.forecast,
	spent: t.spent,
	currency: t.currency,
	bucket: t.bucket && {
		target: t.bucket.target,
		putAside: t.bucket.putAside,
		perDayStillNeeded: t.bucket.perDay,
		onTrack: t.bucket.onTrack,
	},
});

export function moreReadTools(deps: Partial<MoreDeps> = {}): ReadTool<any>[] {
	const d: MoreDeps = { ...defaults, ...deps };

	const steps: ReadTool<Record<string, never>> = {
		kind: "read",
		name: "steps",
		description:
			"Lists the small steps from Moosa's daily insight the user answered in the last two weeks: what they said they'd try, how it went, and what they said was not for them.",
		args: z.object({}),
		async run(_a, ctx) {
			const lines = commitmentLines(await d.steps(ctx.userId, ctx.today));
			return {
				count: lines.length,
				steps: lines.map((l) =>
					l.evidence ? `${l.text} ${l.evidence}` : l.text,
				),
			};
		},
	};

	const balance: ReadTool<Record<string, never>> = {
		kind: "read",
		name: "balance",
		description:
			"Answers how much money the user has right now and what is safe to spend per day until payday or the month's end, after bills still due and saving. Use it for can I afford, how much do I have, how much can I spend.",
		args: z.object({}),
		async run(_a, ctx) {
			const [live, safe] = await Promise.all([
				d.balance(ctx.userId, ctx.at),
				d.safe(ctx.userId, ctx.at).catch(() => null),
			]);
			if (!live?.balance)
				return {
					none: "Moosa has no balance for the user yet. They can tell you how much they have, and you can set it with balance_set.",
				};
			return {
				balance: live.balance,
				from: live.from,
				asOf: live.asOf,
				...(safe?.perDay && {
					safeToSpendPerDay: safe.perDay,
					leftInAll: safe.left,
					daysLeft: safe.days,
					until: safe.untilPayday ? "payday" : "the end of the month",
				}),
			};
		},
	};

	const dayPlan: ReadTool<{ date: string }> = {
		kind: "read",
		name: "day_plan",
		description:
			"Answers what one day is expected to cost, today or a day ahead (and plan against what was spent for a past day): each event with the money it usually brings, everyday spending, the room left, the goals it touches and Moosa's one suggestion. The date is YYYY-MM-DD.",
		args: z.object({ date: z.string() }),
		async run(a, ctx) {
			if (!ctx.calendar) return { off: CALENDAR_OFF };
			if (!ISO.test(a.date)) return { error: "the date must be YYYY-MM-DD" };
			let plan: Awaited<ReturnType<typeof readDayPlan>>;
			try {
				plan = await d.plan(ctx.userId, a.date);
			} catch (e) {
				if (e instanceof PlanError) return { error: e.message };
				throw e;
			}
			const names = await d.people(ctx.userId).catch(() => []);
			return {
				date: plan.date,
				day: dayWords(plan.date),
				when: plan.when,
				planSetByUser: plan.set,
				currency: plan.expected.currency,
				items: plan.items.map((i) => ({
					title: maskNames(i.title, names),
					...(i.startMin !== null && { from: clock(i.startMin) }),
					...(i.endMin !== null && { to: clock(i.endMin) }),
					expected: i.expected.amount,
					...(i.yours && { setByUser: true }),
					...(i.actual && { spent: i.actual.amount }),
				})),
				everydaySpending: plan.rest.amount,
				expectedInAll: plan.expected.amount,
				...(plan.room && { room: plan.room.amount.amount }),
				...(plan.spent && { spentSoFar: plan.spent.amount }),
				goals: plan.goals.map((g) => ({
					goal: g.words,
					expected: g.expected.amount,
					...(g.left && { left: g.left.amount }),
				})),
				...(plan.suggestion && { suggestion: plan.suggestion.text }),
				...(plan.intentions.length && { intentions: plan.intentions }),
				...(plan.conclusion && { conclusion: plan.conclusion }),
			};
		},
	};

	const trips: ReadTool<{ trip?: string | null }> = {
		kind: "read",
		name: "trips",
		description:
			"Lists the user's trips and days away: dates, what each could cost, what was spent on it and its bucket (the saving goal for it). Give trip, the trip's name, for one trip in full: the forecast line by line (travel, stay, food, pass, ticket, extras), what it does to safe to spend per day, and forecast against actual once it began.",
		args: z.object({ trip: z.string().max(TRIP_TITLE_MAX).nullish() }),
		async run(a, ctx) {
			const [list, names] = await Promise.all([
				d.trips(ctx.userId, ctx.at),
				d.people(ctx.userId).catch(() => []),
			]);
			const one = a.trip ? tripNamed(list, names, a.trip) : null;
			if (!one)
				return {
					count: list.length,
					trips: list.map((t) => summaryOut(t, names)),
				};
			const t = await d.trip(ctx.userId, one.id, ctx.at);
			return {
				...summaryOut(t, names),
				lines: t.lines.map((l) => ({
					line: l.key,
					label: l.label,
					amount: l.amount,
					...(l.basis && { how: l.basis }),
					...(l.edited && { setByUser: true }),
				})),
				...(t.month && {
					safeToSpendPerDay: { without: t.month.before, with: t.month.after },
				}),
				...(t.bucketOffer && { bucketWouldNeedPerDay: t.bucketOffer.perDay }),
				purchasesCounted: t.purchases.length,
				purchasesToConfirm: t.asks.length,
				...(t.actual && {
					actual: t.actual.map((x) => ({
						label: x.label,
						forecast: x.forecast,
						actual: x.actual,
					})),
				}),
				...(t.learned && { learned: t.learned }),
			};
		},
	};

	return [steps, balance, dayPlan, trips];
}

export function moreWriteTools(deps: Partial<MoreDeps> = {}): WriteTool<any>[] {
	const d: MoreDeps = { ...defaults, ...deps };
	const tool = <A>(
		name: string,
		description: string,
		args: z.ZodType<A>,
		card: (args: A, ctx: ToolCtx) => Promise<WriteResult>,
	): WriteTool<A> => ({ kind: "write", name, description, args, card });
	const amount = z.union([z.number(), z.string().max(40)]);
	const tripName = z.string().min(1).max(TRIP_TITLE_MAX);

	const found = async (ctx: ToolCtx, said: string) => {
		const [list, names] = await Promise.all([
			d.trips(ctx.userId, ctx.at),
			d.people(ctx.userId).catch(() => []),
		]);
		const one = tripNamed(list, names, said);
		return one && { trip: one, title: maskNames(one.title, names) };
	};
	const refused = (e: unknown): WriteResult => {
		if (e instanceof TripError || e instanceof PlanError)
			return { ask: e.message };
		throw e;
	};

	return [
		tool(
			"calendar_add",
			'Proposes adding an event to the user\'s calendar in Moosa, like "add a gym session tomorrow at 7am"; the user confirms it with a tap. date is YYYY-MM-DD, today or up to two weeks ahead; start and end are HH:MM in 24-hour time (leave both out for an all-day event; without an end it lasts an hour).',
			z.object({
				title: z.string().trim().min(1).max(DAY_EVENT_TITLE_MAX),
				date: z.string().max(10),
				start: z.string().max(5).nullish(),
				end: z.string().max(5).nullish(),
			}),
			async (a, ctx) => {
				if (!ISO.test(a.date) || a.date < ctx.today)
					return {
						ask: "Which day? I can add events for today or a day ahead.",
					};
				const s = a.start ? HHMM.exec(a.start) : null;
				const e = a.end ? HHMM.exec(a.end) : null;
				if ((a.start && !s) || (a.end && !e) || (!s && e))
					return { ask: "What time does it start?" };
				const startMin = s ? Number(s[1]) * 60 + Number(s[2]) : null;
				const ends = e ? Number(e[1]) * 60 + Number(e[2]) : null;
				const endMin =
					startMin === null
						? null
						: ends === null
							? startMin + 60
							: ends > startMin
								? ends
								: ends + 1440;
				return {
					card: {
						body: "Add this to your calendar?",
						title: `${a.title} · ${dayWords(a.date)}, ${
							startMin === null || endMin === null
								? "all day"
								: `${clock(startMin)} – ${clock(endMin)}`
						}`,
						detail: null,
						confirm: "Add it",
						action: {
							type: "event_add",
							date: a.date,
							title: a.title,
							startMin,
							endMin,
						},
					},
				};
			},
		),
		tool(
			"step_done",
			"Proposes marking the latest step the user said they'd try (see steps) as done, or as not done this time; the user confirms it with a tap. done is true when they say they did it.",
			z.object({ done: z.boolean() }),
			async (a, ctx) => {
				const rows = await d.steps(ctx.userId, ctx.today);
				const row = rows.find(
					(r) => r.answer === "try" && r.forDate <= ctx.today,
				);
				const [line] = row ? commitmentLines([row]) : [];
				if (!row || !line) return { ask: NO_STEP };
				return {
					card: {
						body: a.done
							? "Mark this step as done?"
							: "Mark this as not this time?",
						title: line.text,
						detail: null,
						confirm: a.done ? "I did it" : "Not this time",
						action: {
							type: "step_said",
							id: row.id,
							said: a.done ? "yes" : "not_this_time",
						},
					},
				};
			},
		),
		tool(
			"balance_set",
			"Proposes setting how much money the user has right now, when they tell you their balance; the user confirms it with a tap. amount as the user said it.",
			z.object({ amount }),
			async (a, ctx) => {
				const n = toldAmount(ctx, a.amount);
				if (n === null) return { ask: "How much do you have right now?" };
				const currency =
					(await d.balance(ctx.userId, ctx.at).catch(() => null))?.balance
						?.currency ?? "HUF";
				return {
					card: {
						body: "Set your balance?",
						title: `Balance: ${formatMoney(n, currency)}`,
						detail: "Moosa counts your spending on from this number.",
						confirm: "Set it",
						action: { type: "balance_set", amount: n, currency },
					},
				};
			},
		),
		tool(
			"plan_trip",
			"Proposes planning a trip or a few days away, like \"I'm going skiing 14 to 16 Feb\"; the user confirms it with a tap, and Moosa then works out what it could cost. title is the trip in the user's words; from and to are YYYY-MM-DD (a month without a year is the next one; a trip runs 1 to 21 days).",
			z.object({
				title: tripName,
				from: z.string().max(10),
				to: z.string().max(10),
			}),
			async (a, ctx) => {
				const input = createTripSchema.safeParse(a);
				if (!input.success || input.data.to < ctx.today)
					return {
						ask: "Which days? A trip runs 1 to 21 days and ends today or later.",
					};
				const { title, from, to } = input.data;
				const same = (await d.trips(ctx.userId, ctx.at)).some(
					(t) =>
						fold(t.title) === fold(title) && t.from === from && t.to === to,
				);
				if (same) return { ask: "That trip is already planned." };
				return {
					card: {
						body: "Plan this trip?",
						title: `${title} · ${spanWords(from, to)}`,
						detail:
							"I'll work out what it could cost and what that does to your month.",
						confirm: "Plan it",
						action: { type: "trip_add", title, from, to },
					},
				};
			},
		),
		tool(
			"start_bucket",
			"Proposes starting a bucket for a trip: a saving goal for its forecast, put aside day by day until it starts; the user confirms it with a tap. trip is the trip's name.",
			z.object({ trip: tripName }),
			async (a, ctx) => {
				const hit = await found(ctx, a.trip);
				if (!hit) return { ask: WHICH_TRIP };
				if (hit.trip.bucket) return { ask: "That trip already has a bucket." };
				try {
					const card = bucketCard(
						await d.trip(ctx.userId, hit.trip.id, ctx.at),
						hit.title,
					);
					return card
						? { card }
						: {
								ask: "The trip has started, so there is nothing left to save toward.",
							};
				} catch (e) {
					return refused(e);
				}
			},
		),
		tool(
			"change_trip_line",
			"Proposes changing one line of a trip's forecast, like \"make the stay 30 000\"; the user confirms it with a tap. trip is the trip's name, line one of travel, stay, food, pass, ticket, extras, amount as the user said it.",
			z.object({ trip: tripName, line: tripLineKeySchema, amount }),
			async (a, ctx) => {
				const hit = await found(ctx, a.trip);
				if (!hit) return { ask: WHICH_TRIP };
				const n = toldAmount(ctx, a.amount);
				if (n === null || n < 0 || n > TRIP_AMOUNT_MAX)
					return { ask: HOW_MUCH };
				try {
					const t = await d.trip(ctx.userId, hit.trip.id, ctx.at);
					const old = t.lines.find((l) => l.key === a.line);
					if (!old) return { ask: `${hit.title} has no ${a.line} line.` };
					return {
						card: {
							body: "Change this line?",
							title: `${hit.title}: ${old.label} ${formatMoney(Math.round(n), t.currency)}`,
							detail: `was ${formatMoney(old.amount, t.currency)}`,
							confirm: "Change it",
							action: {
								type: "trip_line",
								tripId: t.id,
								line: a.line,
								amount: Math.round(n),
							},
						},
					};
				} catch (e) {
					return refused(e);
				}
			},
		),
		tool(
			"trip_purchase",
			"Proposes counting one purchase as part of a trip, or leaving it out, like \"the bar wasn't part of the trip\"; the user confirms it with a tap. trip is the trip's name, purchase a ref of a payment the user named, answer in or out.",
			z.object({
				trip: tripName,
				purchase: z.string().min(1).max(20),
				answer: z.enum(["in", "out"]),
			}),
			async (a, ctx) => {
				const hit = await found(ctx, a.trip);
				if (!hit) return { ask: WHICH_TRIP };
				const purchase = ctx.refs.purchases.get(a.purchase);
				if (!purchase) return { ask: WHICH_PURCHASE };
				return {
					card: {
						body:
							a.answer === "in"
								? "Count this as part of the trip?"
								: "Leave this out of the trip?",
						title: purchase.title,
						detail: hit.title,
						confirm: a.answer === "in" ? "Part of it" : "Leave it out",
						action: {
							type: "trip_match",
							tripId: hit.trip.id,
							transactionId: purchase.id,
							answer: a.answer,
						},
					},
				};
			},
		),
	];
}
