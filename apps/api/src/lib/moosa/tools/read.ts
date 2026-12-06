import { calendarEvents, db, sql } from "@moosa/db";
import { CATEGORY_PRESETS, categoryWords } from "@moosa/shared";
import { z } from "zod";
import { moneyQuestionsFor } from "../../categorise/questions";
import { buildContext } from "../../context";
import { maskNames, peopleNames } from "../../days/people";
import { shopName } from "../../habits/claims";
import { localDay, localTime, toInstant } from "../../import/values";
import { formatMoney } from "../../money";
import { hiddenKeys, maskPeople } from "../../money/store";
import { CHAT_CONTEXT_WINDOW_DAYS } from "../../purchase-context/rules";
import { addDays } from "../../score/util";
import { has } from "../act";
import { realNames } from "../change";
import { clampRange, NO_LOOKUP, runLookup } from "../lookup";
import type { AskedPeriod } from "../period";
import { earlierLike } from "../period";
import {
	dayLabel,
	loadPurchases,
	mainCurrency,
	type PurchaseRow,
	packPurchase,
	purchaseTitle,
} from "../purchases";
import { buildReport, type Focus, type ReportRow } from "../report";
import { loadReportData } from "../report-load";
import { toldRefsFor } from "../told";
import type { ReadTool, ToolCtx } from "./types";

export type ReadDeps = {
	reportData: typeof loadReportData;
	purchases: typeof loadPurchases;
	lookup: typeof runLookup;
	hidden: (userId: string) => Promise<ReadonlyMap<string, string | null>>;
	questions: typeof moneyQuestionsFor;
	realNames: typeof realNames;
	events: typeof loadEvents;
	people: typeof peopleNames;
};

const loadEvents = (userId: string, lo: Date, hi: Date) =>
	db
		.select({
			kind: calendarEvents.kind,
			title: calendarEvents.title,
			startsAt: calendarEvents.startsAt,
			endsAt: calendarEvents.endsAt,
		})
		.from(calendarEvents)
		.where(
			sql`${calendarEvents.userId} = ${userId} and ${calendarEvents.startsAt} < ${hi} and ${calendarEvents.endsAt} > ${lo}`,
		)
		.orderBy(calendarEvents.startsAt);

const defaults: ReadDeps = {
	reportData: loadReportData,
	purchases: loadPurchases,
	lookup: runLookup,
	hidden: hiddenKeys,
	questions: moneyQuestionsFor,
	realNames,
	events: loadEvents,
	people: peopleNames,
};

const MAX_EVENTS = 35;
const MAX_SPAN_DAYS = 30;
const TITLE_CHARS = 60;
const dayWords = new Intl.DateTimeFormat("en-GB", {
	weekday: "long",
	day: "numeric",
	month: "long",
	timeZone: "UTC",
});

const MAX_ROWS = 30;
const TOP = 8;
const BANDS = ["morning", "afternoon", "evening", "night"] as const;

const KEPT = [
	"range",
	"kind",
	"from",
	"to",
	"soFar",
	"noData",
	"dataFrom",
	"spent",
	"billsLeftOut",
	"otherCurrencies",
	"impulseTotal",
	"impulseCount",
	"youAnswered",
	"biggest",
	"impulse",
	"usual",
	"noUsualYet",
	"compare",
	"busiestDays",
	"usualDay",
	"weekdays",
	"labelled",
	"specialDays",
	"context",
];

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const NAME_MIN = 3;

const fold = (s: string) =>
	s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

function lookupPeriod(
	from: string | null,
	to: string | null,
	today: string,
): AskedPeriod {
	let end = to && ISO.test(to) && to <= today ? to : today;
	let start =
		from && ISO.test(from) && from <= today ? from : addDays(end, -29);
	if (start > end) [start, end] = [end, start];
	const lastDay = addDays(`${addDays(start, 31).slice(0, 8)}01`, -1);
	const month =
		start.endsWith("-01") &&
		start.slice(0, 7) === end.slice(0, 7) &&
		(end === lastDay || end === today);
	return {
		kind: start === end ? "day" : month ? "month" : "range",
		from: start,
		to: end,
		partial: end === today,
	};
}

function dataRange(period: AskedPeriod, today: string) {
	const periods = [period, ...(period.compare ? [period.compare] : [])];
	const starts = [
		...periods.flatMap((p) => [p.from, ...earlierLike(p).map((e) => e.from)]),
		addDays(`${today.slice(0, 8)}01`, -100),
	].sort();
	const daysFrom = [...periods.map((p) => p.from), addDays(today, -7)].sort();
	return { from: starts[0] as string, daysFrom: daysFrom[0] as string };
}

function breakdown(
	rows: ReportRow[],
	whole: number,
	key: (r: ReportRow) => string | null,
) {
	const sums = new Map<string, { n: number; sum: number }>();
	for (const r of rows) {
		const k = key(r);
		if (k === null) continue;
		const s = sums.get(k) ?? { n: 0, sum: 0 };
		sums.set(k, { n: s.n + 1, sum: s.sum + Number(r.amount) });
	}
	return [...sums]
		.sort((a, b) => b[1].sum - a[1].sum)
		.slice(0, TOP)
		.map(([name, s]) => ({
			name,
			amount: s.sum.toFixed(2),
			purchases: s.n,
			share: String(whole > 0 ? Math.round((s.sum / whole) * 100) : 0),
		}));
}

function refFor(
	ctx: ToolCtx,
	p: { id: string; title: string; occurredAt: Date },
	named = false,
): string {
	for (const [ref, known] of ctx.refs.purchases)
		if (known.id === p.id) {
			if (named) ctx.refs.purchases.set(ref, { ...known, named: true });
			return ref;
		}
	const ref = `r${[...ctx.refs.purchases.keys()].filter((k) => k.startsWith("r")).length + 1}`;
	const open = addDays(ctx.today, -(CHAT_CONTEXT_WINDOW_DAYS - 1));
	ctx.refs.purchases.set(ref, {
		id: p.id,
		title: p.title,
		settled: localDay(p.occurredAt) < open,
		...(named && { named: true as const }),
	});
	return ref;
}

const reportTitle = (r: ReportRow, today: string) => {
	const lead =
		r.shop ??
		(r.category
			? categoryWords(r.category).replace(/^./, (c) => c.toUpperCase())
			: "A purchase");
	return `${lead} \u00b7 ${formatMoney(Number(r.amount), r.currency)} \u00b7 ${dayLabel(localDay(r.occurredAt), today)}`;
};

const bandOf = (r: PurchaseRow) =>
	buildContext({
		transaction: { ...r, locationType: null },
		events: [],
		workouts: [],
		transactions: [],
	}).timeOfDay;

const categories = CATEGORY_PRESETS.join(", ");

export function readTools(deps: Partial<ReadDeps> = {}): ReadTool<any>[] {
	const d: ReadDeps = { ...defaults, ...deps };

	const spending: ReadTool<{
		from: string;
		to: string;
		category?: string;
		shop?: string;
		label?: string;
		compareFrom?: string;
		compareTo?: string;
	}> = {
		kind: "read",
		name: "spending",
		description: `Answers how much the user spent in a period: the total, per category and shop with the share of the whole, what is usual, the busiest days, and a comparison with a second period (compareFrom and compareTo). Dates are YYYY-MM-DD; give at most one of category (one of ${categories}), shop or label to narrow it.`,
		args: z.object({
			from: z.string(),
			to: z.string(),
			category: z.string().optional(),
			shop: z.string().optional(),
			label: z.string().optional(),
			compareFrom: z.string().optional(),
			compareTo: z.string().optional(),
		}),
		async run(a, ctx) {
			const period = lookupPeriod(a.from, a.to, ctx.today);
			if (a.compareFrom && a.compareTo)
				period.compare = lookupPeriod(a.compareFrom, a.compareTo, ctx.today);
			const range = dataRange(period, ctx.today);
			const data = await d.reportData(
				ctx.userId,
				range.from,
				ctx.today,
				range.daysFrom,
				ctx.calendar,
			);
			const focus: Focus | null = a.category
				? { what: "category", key: a.category }
				: a.shop
					? { what: "shop", name: a.shop }
					: a.label
						? { what: "label", label: a.label }
						: null;
			const report = buildReport(period, data, {
				today: ctx.today,
				lang: ctx.lang,
				refFor: (r) => r.id,
				focus,
				calendar: ctx.calendar,
			});
			const narrowed = report.focus as
				| ({ rows?: unknown } & Record<string, unknown>)
				| undefined;
			if (narrowed?.purchases === 0)
				return {
					range: report.range,
					from: period.from,
					to: period.to,
					count: 0,
				};
			const inPeriod = data.rows.filter((r) => {
				const day = localDay(r.occurredAt);
				return !r.fixedCost && day >= period.from && day <= period.to;
			});
			const { currency, total } = mainCurrency(inPeriod);
			const main = inPeriod.filter((r) => r.currency === currency);
			const whole = Number(total);
			const out: Record<string, unknown> = {
				...Object.fromEntries(
					KEPT.filter((k) => k in report).map((k) => [k, report[k]]),
				),
				count: report.count,
				currency,
				categories: breakdown(
					main,
					whole,
					(r) => r.category ?? "uncategorised",
				).map(({ name, ...rest }) => ({ category: name, ...rest })),
				shops: breakdown(main, whole, (r) =>
					r.shop && r.shop !== "Bank transfer" ? r.shop : null,
				).map(({ name, ...rest }) => ({ shop: name, ...rest })),
			};
			const byId = new Map(data.rows.map((r) => [r.id, r]));
			for (const key of ["biggest", "impulse"])
				if (Array.isArray(out[key]))
					out[key] = (out[key] as { ref: string }[]).flatMap((line) => {
						const row = byId.get(line.ref);
						return row
							? [
									{
										...line,
										ref: refFor(ctx, {
											...row,
											title: reportTitle(row, ctx.today),
										}),
									},
								]
							: [];
					});
			if (narrowed) {
				const { rows: _rows, ...rest } = narrowed;
				out.focus = rest;
			}
			return out;
		},
	};

	const purchases: ReadTool<{
		from: string;
		to: string;
		shop?: string;
		category?: string;
		min?: number;
		max?: number;
		timeOfDay?: (typeof BANDS)[number];
		label?: string;
		uncategorised?: boolean;
	}> = {
		kind: "read",
		name: "purchases",
		description: `Lists the user's individual purchases in a period, newest first, at most ${MAX_ROWS} with the count and sum of all that matched. Dates are YYYY-MM-DD; filter by shop, category (one of ${categories}, or transfer), min and max amount, timeOfDay, label or uncategorised. Bills (rent, subscriptions, transfers) are listed only when you give their shop or category.`,
		args: z.object({
			from: z.string(),
			to: z.string(),
			shop: z.string().optional(),
			category: z.string().optional(),
			min: z.number().optional(),
			max: z.number().optional(),
			timeOfDay: z.enum(BANDS).optional(),
			label: z.string().optional(),
			uncategorised: z.boolean().optional(),
		}),
		async run(a, ctx) {
			const { from, to } = clampRange(a.from, a.to, ctx.today);
			const [loaded, hidden, more] = await Promise.all([
				d.purchases(ctx.userId, from, to),
				d.hidden(ctx.userId),
				d.reportData(ctx.userId, from, to, to, false).catch(() => null),
			]);
			const known = new Map((more?.rows ?? []).map((r) => [r.id, r]));
			const shop = a.shop?.trim().toLowerCase();
			const label = a.label?.trim().toLowerCase();
			const word = shop ? fold(shop) : "";
			const said = word.length >= NAME_MIN && has(fold(ctx.question), word);
			const real = said
				? await d
						.realNames(ctx.userId, from, to)
						.catch(() => new Map<string, string>())
				: new Map<string, string>();
			const raw = new Map(
				loaded.map((r) => [
					r.id,
					fold(
						`${real.get(r.id) ?? ""} ${r.merchantName ?? ""} ${r.merchantRaw}`,
					),
				]),
			);
			const viaName = (id: string) => said && has(raw.get(id) ?? "", word);
			const byShop = (r: PurchaseRow) =>
				(shopName(r) ?? "").toLowerCase().includes(shop ?? "");
			const matches = maskPeople(
				loaded as (PurchaseRow & { source: string })[],
				hidden,
			)
				.filter(
					(r) =>
						(a.category
							? r.category === a.category
							: Boolean(shop) || !r.fixedCost) &&
						(!a.uncategorised || r.category === null) &&
						(!shop || byShop(r) || viaName(r.id)) &&
						(a.min === undefined || Number(r.amount) >= a.min) &&
						(a.max === undefined || Number(r.amount) <= a.max) &&
						(!a.timeOfDay || bandOf(r) === a.timeOfDay) &&
						(!label || known.get(r.id)?.label?.toLowerCase() === label),
				)
				.sort((x, y) => y.occurredAt.getTime() - x.occurredAt.getTime());
			const { currency, total } = mainCurrency(matches);
			return {
				from,
				to,
				count: matches.length,
				sum: total,
				currency,
				...(matches.length > MAX_ROWS && { cut: true }),
				rows: matches.slice(0, MAX_ROWS).map((r) => {
					const named = Boolean(shop) && !byShop(r) && viaName(r.id);
					return {
						ref: refFor(
							ctx,
							{ ...r, title: purchaseTitle(r, ctx.today) },
							named,
						),
						...packPurchase(r, ctx.today),
						said: known.get(r.id)?.said ?? null,
						...(named && { named: true }),
					};
				}),
			};
		},
	};

	const day: ReadTool<{ date: string }> = {
		kind: "read",
		name: "day",
		description:
			"Answers how one past day went: its score and what shaped it, goal check-ins, how the day felt and what was bought. The date is YYYY-MM-DD, within the last four weeks and before today.",
		args: z.object({ date: z.string() }),
		async run(a, ctx) {
			const found = await d.lookup(
				ctx.userId,
				{ ...NO_LOOKUP, what: "day", from: a.date },
				ctx.at,
				ctx.refs,
			);
			if (!found.review) return found;
			const more = await d
				.reportData(ctx.userId, a.date, ctx.today, a.date, ctx.calendar)
				.catch(() => null);
			const context =
				more &&
				buildReport(
					{ kind: "day", from: a.date, to: a.date, partial: false },
					more,
					{
						today: ctx.today,
						lang: ctx.lang,
						refFor: (r) => r.id,
						calendar: ctx.calendar,
					},
				).context;
			const review = found.review as { contributors?: { key: string }[] };
			return {
				...found,
				...(!ctx.calendar && {
					review: {
						...review,
						contributors: review.contributors?.filter(
							(c) => c.key !== "day_fit",
						),
					},
				}),
				...(context ? { context } : {}),
			};
		},
	};

	const calendar: ReadTool<{ from: string; to: string }> = {
		kind: "read",
		name: "calendar",
		description:
			"Lists the events in the user's calendar between two dates, past or coming (up to 30 days ahead): each day with its events' titles and times. Use it for anything about their schedule, classes, deadlines, plans or what is coming up, and together with spending to say which coming days or events usually cost them money. Dates are YYYY-MM-DD, at most 31 days apart. Write days and times exactly as given.",
		args: z.object({ from: z.string(), to: z.string() }),
		async run(a, ctx) {
			if (!ctx.calendar)
				return {
					off: 'The user turned off "Let the AI read your calendar" in Settings, so the events can\'t be read. Tell them that.',
				};
			if (!ISO.test(a.from) || !ISO.test(a.to))
				return { error: "dates must be YYYY-MM-DD" };
			const [from, asked] = [a.from, a.to].sort() as [string, string];
			const to = [asked, addDays(from, MAX_SPAN_DAYS)].sort()[0] as string;
			const lo = toInstant(from, "00:00");
			const [rows, names] = await Promise.all([
				d.events(ctx.userId, lo, toInstant(addDays(to, 1), "00:00")),
				d.people(ctx.userId).catch(() => []),
			]);
			const seen = new Set<string>();
			const events = rows.filter((e) => {
				const key = `${e.title.trim().toLowerCase()} ${e.startsAt.getTime()}`;
				return !seen.has(key) && seen.add(key);
			});
			const days = new Map<string, Record<string, unknown>[]>();
			for (const e of events.slice(0, MAX_EVENTS)) {
				const date = localDay(e.startsAt < lo ? lo : e.startsAt);
				const title = maskNames(e.title, names).slice(0, TITLE_CHARS);
				days.set(date, [
					...(days.get(date) ?? []),
					e.kind === "all_day"
						? { title, allDay: true }
						: e.kind === "deadline"
							? { title, deadline: true, at: localTime(e.endsAt) }
							: { title, from: localTime(e.startsAt), to: localTime(e.endsAt) },
				]);
			}
			return {
				from,
				to,
				count: events.length,
				...(events.length > MAX_EVENTS && { shown: MAX_EVENTS }),
				days: [...days].map(([date, list]) => ({
					date,
					day: dayWords.format(new Date(`${date}T12:00:00Z`)),
					when:
						date < ctx.today ? "past" : date === ctx.today ? "today" : "coming",
					events: list,
				})),
			};
		},
	};

	const pauses: ReadTool<Record<string, never>> = {
		kind: "read",
		name: "pauses",
		description:
			"Answers what the user wrote at their latest Pauses, the moments MoosPause stopped an online checkout: the site, what they decided and why.",
		args: z.object({}),
		run: (_a, ctx) =>
			d.lookup(ctx.userId, { ...NO_LOOKUP, what: "pauses" }, ctx.at, ctx.refs),
	};

	const openQuestions: ReadTool<Record<string, never>> = {
		kind: "read",
		name: "open_questions",
		description:
			"Lists the open questions Moosa has for the user that come with a goal to set up: an id, what the goal would be, and how many purchases and how much they cover. Use it before teach_answer.",
		args: z.object({}),
		async run(_a, ctx) {
			const asked = await d.questions(ctx.userId, ctx.at).catch(() => []);
			return {
				count: asked.length,
				questions: asked
					.filter((q) => q.offer)
					.slice(0, 10)
					.map((q) => ({
						id: q.id,
						goal: q.offerLabel,
						purchases: q.count,
						total: q.total,
					})),
			};
		},
	};

	const told: ReadTool<{ query: string }> = {
		kind: "read",
		name: "told",
		description:
			"Answers what the user told Moosa in their own words about a purchase, a person, a trip or an event, with the purchases those words are attached to. The query is a few words naming the topic.",
		args: z.object({ query: z.string() }),
		run: (a, ctx) =>
			d.lookup(
				ctx.userId,
				{
					...NO_LOOKUP,
					what: "told",
					told: toldRefsFor(a.query, ctx.pack.told ?? []),
				},
				ctx.at,
				ctx.refs,
			),
	};

	return [spending, purchases, day, calendar, pauses, told, openQuestions];
}
