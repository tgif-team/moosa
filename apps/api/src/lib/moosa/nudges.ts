/**
 * Nudges before the decision (#272), read from and written to the database:
 * the plan the phone schedules, the place card "Show me" opens, the choice,
 * and the echo on Today and the goal. The rules are in plan.ts (pure).
 */

import {
	and,
	calendarEvents,
	db,
	desc,
	eq,
	nudgeChoices,
	sql,
	transactions,
} from "@moosa/db";
import type {
	Goal,
	Money,
	NudgeCard,
	NudgeChoiceInput,
	NudgeEcho,
	Pattern,
	PlannedNotification,
} from "@moosa/shared";
import { formatMoney } from "../money";
import { patternService } from "../patterns/default";
import { localDay, shiftDay } from "../patterns/similar";
import { getUserGoals } from "../pause/goals";
import { isSameMerchant, PLACES, type Place, topPrice } from "./alternatives";
import { fittingNearby, OSM_ATTRIBUTION, placesAround } from "./osm";
import {
	cardUrl,
	conflictingGoal,
	goalShort,
	HORIZON_DAYS,
	LEAD_MIN,
	localInstant,
	type NudgeWindow,
	nudgeNotification,
	nudgeWindows,
	type PlanChoice,
	type PlanPurchase,
	placesFor,
	planNudges,
	usualName,
} from "./plan";

/** About this many of a weekday in a month. */
const WEEKS_PER_MONTH = 4.3;

const ft = (m: Money) => formatMoney(Number(m.amount), m.currency);

async function shownPatterns(userId: string): Promise<Pattern[]> {
	return (await patternService.list(userId)).patterns;
}

async function purchasesSince(
	userId: string,
	from: Date,
): Promise<PlanPurchase[]> {
	const rows = await db
		.select({
			category: transactions.category,
			merchantName: transactions.merchantName,
			merchantRaw: transactions.merchantRaw,
			amount: transactions.amount,
			occurredAt: transactions.occurredAt,
		})
		.from(transactions)
		.where(
			and(
				eq(transactions.userId, userId),
				sql`${transactions.occurredAt} >= ${from.toISOString()}`,
				sql`${transactions.amount} > 0`,
			),
		);
	return rows;
}

const placeById = (id: string | null) =>
	id ? (PLACES.find((p) => p.id === id) ?? null) : null;

/** The purchase at the chosen place after the choice, and what it kept. */
function keptBy(
	choice: {
		placeId: string | null;
		createdAt: Date;
		usualAmount: string | null;
		currency: string | null;
	},
	purchases: PlanPurchase[],
): Money | null {
	const place = placeById(choice.placeId);
	if (!place || !choice.usualAmount) return null;
	const paid = purchases.find(
		(t) =>
			t.occurredAt >= new Date(choice.createdAt.getTime() - 60_000) &&
			[place.name, ...place.merchantNames].some(
				(n) =>
					isSameMerchant(t.merchantName ?? t.merchantRaw, n) ||
					isSameMerchant(t.merchantRaw, n),
			),
	);
	if (!paid) return null;
	return {
		amount: String(
			Math.max(0, Math.round(Number(choice.usualAmount) - Number(paid.amount))),
		),
		currency: choice.currency ?? "HUF",
	};
}

async function choicesToday(userId: string, now: Date) {
	const start = localInstant(localDay(now), "00:00");
	return db
		.select()
		.from(nudgeChoices)
		.where(
			and(
				eq(nudgeChoices.userId, userId),
				sql`${nudgeChoices.createdAt} >= ${start.toISOString()}`,
			),
		)
		.orderBy(desc(nudgeChoices.createdAt));
}

export async function planFor(
	userId: string,
	now = new Date(),
): Promise<PlannedNotification[]> {
	const today = localDay(now);
	const start = localInstant(today, "00:00");
	const end = localInstant(shiftDay(today, HORIZON_DAYS), "00:00");
	const [patterns, goals, purchases, choices, events] = await Promise.all([
		shownPatterns(userId),
		getUserGoals(userId),
		purchasesSince(userId, start),
		choicesToday(userId, now),
		db
			.select({
				kind: calendarEvents.kind,
				startsAt: calendarEvents.startsAt,
				endsAt: calendarEvents.endsAt,
			})
			.from(calendarEvents)
			.where(
				and(
					eq(calendarEvents.userId, userId),
					sql`${calendarEvents.startsAt} >= ${start.toISOString()}`,
					sql`${calendarEvents.startsAt} < ${end.toISOString()}`,
				),
			),
	]);
	const planChoices: PlanChoice[] = choices.map((c) => ({
		patternId: c.patternId,
		choice: c.choice as PlanChoice["choice"],
		placeName: c.placeName,
		at: c.createdAt,
		kept: keptBy(c, purchases),
	}));
	return planNudges({
		now,
		patterns,
		goals,
		today: purchases,
		choices: planChoices,
		events,
	});
}

/**
 * The demo's "Play Tuesday": the next window of the strongest nudgeable
 * pattern, to fire in `inSeconds`. Skips the sequence rules and today's
 * cancels, never the pattern, the goal or the places.
 */
export async function demoNudge(
	userId: string,
	inSeconds: number,
	now = new Date(),
): Promise<PlannedNotification | null> {
	const [patterns, goals] = await Promise.all([
		shownPatterns(userId),
		getUserGoals(userId),
	]);
	const windows = nudgeWindows({
		now: new Date(now.getTime() + 24 * 3_600_000),
		patterns,
		goals,
		today: [],
		choices: [],
		events: [],
	}).sort(
		(a, b) =>
			b.pattern.matched - a.pattern.matched || a.at.getTime() - b.at.getTime(),
	);
	const win = windows[0];
	if (!win) return null;
	return {
		...nudgeNotification(win),
		id: `demo:${win.pattern.id}`,
		fireAt: new Date(now.getTime() + inSeconds * 1000).toISOString(),
	};
}

/** Why this place, said without money: the card's big number says that. */
const WHY: Record<Place["kind"], string> = {
	grocery: "Ready food on the shelf, in and out in two minutes",
	bakery: "Fresh, quick, easy to eat on the way",
	fast_food: "Just as quick as your usual, a lighter bite",
	restaurant: "A proper sit-down meal after a long day",
	canteen: "A full hot meal at student prices",
	clothes: "The same basics for less",
};

function whyLine(place: Place): string {
	return WHY[place.kind];
}

/** "a soup" → "soup": the card puts its own capital and price after it. */
const bareItem = (item: string) => item.replace(/^(a|an|the)\s+/i, "");

const routeUrl = (from: { lat: number; lng: number } | null, to: Place) => {
	const daddr =
		to.lat !== undefined && to.lng !== undefined
			? `${to.lat},${to.lng}`
			: encodeURIComponent(to.address);
	const saddr = from ? `&saddr=${from.lat},${from.lng}` : "";
	return `https://maps.apple.com/?daddr=${daddr}${saddr}&dirflg=w`;
};

export function patternTitle(p: Pattern): string {
	const who = usualName(p);
	return `${who.charAt(0).toUpperCase()}${who.slice(1)} on ${p.situation.label}`;
}

export function patternDetail(p: Pattern): string {
	const parts: string[] = [];
	if (p.typicalTime) parts.push(`Around ${p.typicalTime}`);
	const streak = p.streak ?? 0;
	if (streak >= 2)
		parts.push(`${streak} ${p.situation.weekday ? "weeks" : "times"} in a row`);
	else parts.push(`${p.matched} of the last ${p.of}`);
	return parts.join(", ");
}

export async function cardFor(
	userId: string,
	patternId: string,
	at: Date,
	deps: { nearby?: typeof placesAround } = {},
): Promise<NudgeCard | null> {
	const [patterns, goals] = await Promise.all([
		shownPatterns(userId),
		getUserGoals(userId),
	]);
	const pattern = patterns.find((p) => p.id === patternId);
	if (!pattern) return null;
	const goal: Goal | null = conflictingGoal(pattern, goals);
	const { spot, places } = placesFor(pattern, goals, at);
	if (!places.length) return null;
	const usual = usualName(pattern);
	const [choice] = (await choicesToday(userId, new Date())).filter(
		(c) => c.patternId === patternId,
	);
	const nearby = spot
		? await fittingNearby(
				await (deps.nearby ?? placesAround)(spot.id, spot),
				spot,
				{
					usual,
					goalWords: goal?.originalWords ?? null,
					exclude: [pattern.shop ?? "", ...places.map((p) => p.name)].filter(
						Boolean,
					),
				},
			)
		: [];
	const perMonth = pattern.situation.weekday
		? WEEKS_PER_MONTH
		: (pattern.matched / pattern.of) * WEEKS_PER_MONTH;
	return {
		places: places.map((p) => ({
			placeId: p.placeId,
			name: p.name,
			item: bareItem(p.place.priceItem ?? p.place.priceRange?.label ?? "meal"),
			price: p.price,
			saves: p.saves,
			walkMinutes: p.walkMinutes,
			address: p.place.address,
			lat: p.place.lat ?? null,
			lng: p.place.lng ?? null,
			why: whyLine(p.place),
			monthSaves: {
				amount: String(
					Math.round((Number(p.saves.amount) * perMonth) / 100) * 100,
				),
				currency: p.saves.currency,
			},
			routeUrl: routeUrl(spot, p.place),
		})),
		usual: {
			name: usual.charAt(0).toUpperCase() + usual.slice(1),
			cost: pattern.usualCost,
			lat: spot?.lat ?? null,
			lng: spot?.lng ?? null,
		},
		pattern: {
			id: pattern.id,
			title: patternTitle(pattern),
			detail: patternDetail(pattern),
			occasions: (pattern.occasions ?? []).map((o) => o.happened),
		},
		goal: goal
			? {
					id: goal.id,
					words: goal.originalWords,
					short: goalShort(goal.originalWords),
				}
			: null,
		alsoNearby: nearby,
		attribution: nearby.length ? OSM_ATTRIBUTION : null,
		choice: choice
			? { choice: choice.choice as "going" | "fine", placeId: choice.placeId }
			: null,
		at: at.toISOString(),
	};
}

export async function choose(
	userId: string,
	input: NudgeChoiceInput,
	now = new Date(),
): Promise<{ ok: boolean }> {
	const [patterns, goals] = await Promise.all([
		shownPatterns(userId),
		getUserGoals(userId),
	]);
	const pattern = patterns.find((p) => p.id === input.patternId);
	if (!pattern) return { ok: false };
	const goal = conflictingGoal(pattern, goals);
	const place = placeById(input.placeId);
	if (input.choice === "going" && !place) return { ok: false };
	await db.insert(nudgeChoices).values({
		userId,
		patternId: pattern.id,
		placeId: place?.id ?? null,
		placeName: place?.name ?? null,
		choice: input.choice,
		usualAmount: pattern.usualCost.amount,
		currency: pattern.usualCost.currency,
		goalId: goal?.id ?? null,
		at: input.at ? new Date(input.at) : now,
	});
	// "It's fine" teaches Moosa: the pattern is set aside and never nudges again.
	if (input.choice === "fine")
		await patternService.verdict(userId, pattern.id, "fine");
	return { ok: true };
}

export async function echoFor(
	userId: string,
	now = new Date(),
): Promise<NudgeEcho> {
	const [latest] = (await choicesToday(userId, now)).filter(
		(c) => c.choice === "going",
	);
	if (!latest?.placeName) return { echo: null };
	const [purchases, goals] = await Promise.all([
		purchasesSince(userId, localInstant(localDay(now), "00:00")),
		getUserGoals(userId),
	]);
	const goal = goals.find((g) => g.id === latest.goalId) ?? null;
	const toward =
		goal?.type === "save_toward" ? goalShort(goal.originalWords) : null;
	const kept = keptBy(latest, purchases);
	const place = placeById(latest.placeId);
	const top = place ? topPrice(place, latest.currency ?? "HUF") : null;
	const price: Money | null =
		top === null
			? null
			: { amount: String(top), currency: latest.currency ?? "HUF" };
	if (kept)
		return {
			echo: {
				status: "picked",
				placeName: latest.placeName,
				goalId: goal?.id ?? null,
				kept,
				price,
				line: toward
					? `You picked ${latest.placeName}, ${ft(kept)} back toward ${toward}.`
					: `You picked ${latest.placeName}, ${ft(kept)} less than usual.`,
			},
		};
	return {
		echo: {
			status: "going",
			placeName: latest.placeName,
			goalId: goal?.id ?? null,
			kept: null,
			price,
			line: `Going to ${latest.placeName}. Pay there and it counts${toward ? ` toward ${toward}` : ""}.`,
		},
	};
}

export type { NudgeWindow };
export { cardUrl, LEAD_MIN };
