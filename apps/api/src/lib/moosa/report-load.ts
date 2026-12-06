import {
	and,
	calendarEvents,
	dailyScores,
	db,
	eq,
	purchaseContext,
	sql,
	transactionFlags,
	transactions,
	workouts,
} from "@moosa/db";
import {
	categoryWords,
	type PurchaseContextKind,
	saysNotKnown,
} from "@moosa/shared";
import { dayFeels } from "../checkin";
import { shopName } from "../habits/claims";
import { FIXED_CATEGORIES } from "../import/normalise";
import { localDay } from "../import/values";
import { sharesOf, yourPart } from "../money/splits";
import { hiddenKeys, keyOf, maskPeople } from "../money/store";
import { LONG_DAY_HOURS } from "../patterns/similar";
import { dbPatternStore } from "../patterns/store";
import { exceptionKind } from "../review/exceptions";
import { addDays } from "../score/util";
import type { DayFacts, ReportData, ReportRow } from "./report";

/** A label is the user's words; one that holds a long number is left out. */
export function labelWords(note: string | null | undefined): string | null {
	const n = note?.replace(/\s+/g, " ").trim();
	if (!n || /\d{5,}/.test(n) || saysNotKnown(n)) return null;
	return n.length > 60 ? `${n.slice(0, 57)}…` : n;
}

async function rowsFor(
	userId: string,
	from: string,
	to: string,
): Promise<ReportRow[]> {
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
			dateOnly: transactionFlags.dateOnly,
			source: transactions.source,
		})
		.from(transactions)
		.leftJoin(
			transactionFlags,
			eq(transactionFlags.transactionId, transactions.id),
		)
		.where(
			sql`${transactions.userId} = ${userId} and ${transactions.occurredAt} >= ${new Date(`${addDays(from, -1)}T00:00:00Z`)} and ${transactions.occurredAt} < ${new Date(`${addDays(to, 2)}T00:00:00Z`)}`,
		)
		.orderBy(sql`${transactions.occurredAt} desc`);
	const inRange = yourPart(rows, await sharesOf(userId)).filter((r) => {
		const d = localDay(r.occurredAt);
		return d >= from && d <= to;
	});
	// #253: payee key → the user's note, for every payee they answered about.
	const hidden = await hiddenKeys(userId);
	const said = new Map(
		(
			await db
				.select({
					id: purchaseContext.transactionId,
					kind: purchaseContext.kind,
				})
				.from(purchaseContext)
				.where(eq(purchaseContext.userId, userId))
		).map((r) => [r.id, r.kind as PurchaseContextKind | null]),
	);
	const patterns = new Map<string, string>();
	try {
		for (const p of await dbPatternStore.list(userId)) {
			if (!p.active || p.verdict === "fine") continue;
			const words = `${categoryWords(p.data.category)} on ${p.data.situation.label}`;
			for (const e of p.data.evidence)
				for (const id of e.transactionIds) patterns.set(id, words);
		}
	} catch {
		console.warn("[moosa] patterns not read");
	}
	return inRange.map((r) => {
		// #199: the name is masked before anything leaves; the user's own
		// words for the payee travel instead (#231 boundary, smallest piece).
		const label = labelWords(hidden.get(keyOf(r)));
		const [masked = r] = maskPeople([r], hidden);
		const isPerson = masked !== r;
		const flags = {
			dateOnly: r.dateOnly ?? false,
			fixedCost:
				(r.fixedCost ?? false) || FIXED_CATEGORIES.has(r.category ?? ""),
		};
		return {
			id: r.id,
			amount: r.amount,
			currency: r.currency,
			shop:
				// A person is never named: the user's own words go as the label.
				isPerson ? "Bank transfer" : shopName({ ...masked, ...flags }),
			category: r.category,
			occurredAt: r.occurredAt,
			...flags,
			said: said.get(r.id) ?? null,
			label,
			pattern: patterns.get(r.id) ?? null,
		};
	});
}

async function firstDayOf(userId: string): Promise<string | null> {
	const [row] = await db
		.select({ first: sql<Date | null>`min(${transactions.occurredAt})` })
		.from(transactions)
		.where(eq(transactions.userId, userId));
	const first = row?.first;
	return first ? localDay(new Date(first)) : null;
}

/** What each day was like: calendar (switch on), training, check-in, score. */
async function daysFor(
	userId: string,
	from: string,
	to: string,
	calendar: boolean,
): Promise<{
	days: Map<string, DayFacts>;
	specialDays: ReportData["specialDays"];
}> {
	const days = new Map<string, DayFacts>();
	const at = (date: string) => {
		let f = days.get(date);
		if (!f) {
			f = {};
			days.set(date, f);
		}
		return f;
	};
	const lo = new Date(`${addDays(from, -1)}T00:00:00Z`);
	const hi = new Date(`${addDays(to, 2)}T00:00:00Z`);
	const specialDays: ReportData["specialDays"] = [];
	const inRange = (d: string) => d >= from && d <= to;
	const [events, trained, feels, scores] = await Promise.all([
		calendar
			? db
					.select({
						kind: calendarEvents.kind,
						title: calendarEvents.title,
						startsAt: calendarEvents.startsAt,
						endsAt: calendarEvents.endsAt,
					})
					.from(calendarEvents)
					.where(
						sql`${calendarEvents.userId} = ${userId} and ${calendarEvents.startsAt} < ${hi} and ${calendarEvents.endsAt} >= ${lo}`,
					)
			: Promise.resolve([]),
		db
			.select({ startedAt: workouts.startedAt })
			.from(workouts)
			.where(
				sql`${workouts.userId} = ${userId} and ${workouts.startedAt} >= ${lo} and ${workouts.startedAt} < ${hi}`,
			),
		dayFeels(userId, from, to).catch(() => new Map()),
		db
			.select({
				date: dailyScores.date,
				score: dailyScores.score,
				contributors: dailyScores.contributors,
			})
			.from(dailyScores)
			.where(
				and(
					eq(dailyScores.userId, userId),
					sql`${dailyScores.date} >= ${from}::date`,
					sql`${dailyScores.date} <= ${to}::date`,
				),
			),
	]);
	for (const e of events) {
		const start = localDay(e.startsAt);
		if (e.kind === "class" && inRange(start)) {
			const hours = (e.endsAt.getTime() - e.startsAt.getTime()) / 3_600_000;
			const f = at(start);
			f.hoursBooked = Math.round(((f.hoursBooked ?? 0) + hours) * 2) / 2;
			if (f.hoursBooked >= LONG_DAY_HOURS) f.longDay = true;
		} else if (e.kind === "deadline") {
			for (const d of [start, addDays(start, -1)])
				if (inRange(d)) at(d).deadline = true;
		} else if (e.kind === "all_day") {
			// The kind ("trip"), never the title (#65).
			const kind = exceptionKind(e.title);
			if (!kind) continue;
			const end = addDays(localDay(new Date(e.endsAt.getTime() - 1)), 0);
			let d = start;
			for (let i = 0; d <= end && i < 14; i++, d = addDays(d, 1))
				if (inRange(d)) at(d).special = kind;
			specialDays.push({
				kind,
				from: start,
				to: [start, end].sort()[1] as string,
			});
		}
	}
	for (const w of trained) {
		const d = localDay(w.startedAt);
		if (inRange(d)) at(d).trained = true;
	}
	for (const [date, feel] of feels) {
		const f = at(date);
		f.feel = feel.feel;
		if (feel.tags.length) f.tags = feel.tags;
	}
	for (const s of scores) {
		const f = at(s.date);
		f.score = s.score;
		const reasons = [...(s.contributors ?? [])]
			.sort((a, b) => Math.abs(b.points) - Math.abs(a.points))
			.slice(0, 3)
			.map((c) => c.label)
			.filter(Boolean);
		if (reasons.length) f.reasons = reasons;
	}
	return { days, specialDays };
}

/**
 * #224: everything a period report needs, from `from` (the earliest day the
 * question, its comparison and its "usual" reach) to `to`; day facts for
 * `daysFrom`…`to`.
 */
export async function loadReportData(
	userId: string,
	from: string,
	to: string,
	daysFrom: string,
	calendar: boolean,
): Promise<ReportData> {
	const [rows, firstDay, days] = await Promise.all([
		rowsFor(userId, from, to),
		firstDayOf(userId),
		daysFor(userId, daysFrom, to, calendar),
	]);
	return { rows, firstDay, ...days };
}
