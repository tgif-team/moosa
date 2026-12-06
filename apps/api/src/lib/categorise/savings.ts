import {
	and,
	bankConnections,
	db,
	savingDestinations as destinations,
	eq,
	moneyIn,
	transactions,
} from "@moosa/db";
import type { Goal, SavingDestination } from "@moosa/shared";
import { fold, merchantKey } from "../import/normalise";
import { getUserGoals } from "../pause/goals";
import { monthsLater, nextDue } from "../score/checkin";
import { SCORE_TIME_ZONE } from "../score/constants";
import { addDays, localParts } from "../score/util";
import { cleanMerchant } from "./brands";
import { keyOf } from "./names";

export const SAVING =
	/\b(vault|pocket|savings?|megtakaritas\w*|revolut trading|trading ?212|lightyear|interactive brokers|ibkr|xtb|etoro|degiro)\b/;

const NOISE =
	/\b(to|from|into|withdrawal|top[ -]?up|transfer|pocket|vault|savings?|megtakaritas\w*|revolut|huf|eur|usd|gbp)\b|\d+/g;

export const isSaving = (folded: string) => SAVING.test(folded);

export function savingDestination(text: string): { key: string; name: string } {
	const brand = cleanMerchant(text);
	if (brand.category === "saved" && brand.merchantName) {
		const name = brand.merchantName;
		return {
			key: merchantKey({ merchantName: name, merchantRaw: name }).slice(0, 80),
			name,
		};
	}
	const words = fold(text).replace(NOISE, " ").split(/\s+/).filter(Boolean);
	const name = words.length
		? words
				.slice(0, 3)
				.map((w) => w.replace(/^./, (c) => c.toUpperCase()))
				.join(" ")
		: "Savings vault";
	return {
		key: merchantKey({ merchantName: name, merchantRaw: name }).slice(0, 80),
		name,
	};
}

export type SavingMove = {
	key: string;
	day: string;
	cents: number;
	currency: string;
};

export type SavingWindow = {
	moves: SavingMove[];
	goalOf: Map<string, string | null>;
	startOf: Map<string, string>;
};

type SaveGoal = Extract<Goal, { type: "save_toward" }>;

export function savingFor(
	goals: Goal[],
	w: SavingWindow,
	today: string,
): Record<string, { saved: string; from: string }> {
	const mine = goals.filter((g): g is SaveGoal => g.type === "save_toward");
	const out: Record<string, { saved: string; from: string }> = {};
	for (const g of [...mine].sort((a, b) => a.id.localeCompare(b.id))) {
		let from = w.startOf.get(g.id) ?? today;
		if (g.every) {
			const by = nextDue(g.by, g.every, today, g.until);
			from = addDays(
				g.every === "week" ? addDays(by, -7) : monthsLater(by, -1),
				1,
			);
		}
		let cents = 0;
		let seen = 0;
		let matched = 0;
		for (const m of w.moves) {
			const mapped = w.goalOf.get(m.key);
			const counts =
				mine.length === 1
					? mapped === undefined || mapped === g.id
					: mapped === g.id;
			if (!counts || m.day < from || m.day > today) continue;
			seen++;
			if (m.currency !== g.target.currency) continue;
			matched++;
			cents += m.cents;
		}
		if (seen > 0 && matched === 0) continue;
		out[g.id] = { saved: (cents / 100).toFixed(2), from };
	}
	return out;
}

type Row = SavingMove & { name: string | null; at: number };

const dayOf = (d: Date) => localParts(d.toISOString(), SCORE_TIME_ZONE).date;

async function rowsOf(userId: string): Promise<Row[]> {
	const [bought, back] = await Promise.all([
		db
			.select()
			.from(transactions)
			.where(
				and(
					eq(transactions.userId, userId),
					eq(transactions.category, "saved"),
				),
			),
		db
			.select()
			.from(moneyIn)
			.where(
				and(eq(moneyIn.userId, userId), eq(moneyIn.category, "from_savings")),
			),
	]);
	return [
		...bought.map((t) => ({
			key: keyOf(t),
			day: dayOf(t.occurredAt),
			cents: Math.round(Number(t.amount) * 100),
			currency: t.currency,
			name: t.merchantName,
			at: t.occurredAt.getTime(),
		})),
		...back.map((t) => ({
			key: t.payerKey,
			day: dayOf(t.occurredAt),
			cents: -Math.round(Number(t.amount) * 100),
			currency: t.currency,
			name: t.payerName,
			at: t.occurredAt.getTime(),
		})),
	];
}

export async function loadSaving(userId: string): Promise<SavingWindow | null> {
	const [connected, rows, mapped, goalRows] = await Promise.all([
		db
			.select({ id: bankConnections.id })
			.from(bankConnections)
			.where(eq(bankConnections.userId, userId))
			.limit(1),
		rowsOf(userId),
		db.select().from(destinations).where(eq(destinations.userId, userId)),
		db.query.goals.findMany({
			columns: { id: true, createdAt: true },
			where: (g, { eq }) => eq(g.userId, userId),
		}),
	]);
	// Without a bank Moosa can't see savings, unless transfers to savings are
	// already here (imported, or the demo persona's pocket, #240).
	if (!connected.length && rows.length === 0) return null;
	return {
		moves: rows.map(({ key, day, cents, currency }) => ({
			key,
			day,
			cents,
			currency,
		})),
		goalOf: new Map(mapped.map((r) => [r.key, r.goalId])),
		startOf: new Map(goalRows.map((g) => [g.id, dayOf(g.createdAt)])),
	};
}

const DESTINATION_DAYS = 92;

export async function savingDestinations(
	userId: string,
	now = new Date(),
): Promise<SavingDestination[]> {
	const since = addDays(dayOf(now), -DESTINATION_DAYS);
	const [rows, mapped, goals] = await Promise.all([
		rowsOf(userId),
		db.select().from(destinations).where(eq(destinations.userId, userId)),
		getUserGoals(userId),
	]);
	const goalOf = new Map(mapped.map((r) => [r.key, r.goalId]));
	const several = goals.filter((g) => g.type === "save_toward").length >= 2;
	const byKey = new Map<string, Row[]>();
	for (const r of rows) {
		if (r.day < since) continue;
		byKey.set(r.key, [...(byKey.get(r.key) ?? []), r]);
	}
	return [...byKey].map(([key, list]) => {
		const counts = new Map<string, number>();
		for (const r of list)
			counts.set(r.currency, (counts.get(r.currency) ?? 0) + 1);
		const currency = [...counts].sort(
			(a, b) => b[1] - a[1] || a[0].localeCompare(b[0]),
		)[0]?.[0] as string;
		const cents = list
			.filter((r) => r.currency === currency)
			.reduce((a, r) => a + r.cents, 0);
		const named = list.filter((r) => r.name).sort((a, b) => b.at - a.at)[0];
		return {
			key,
			name: named?.name ?? key,
			saved: { amount: (cents / 100).toFixed(2), currency },
			goalId: goalOf.get(key) ?? null,
			ask: several && !goalOf.has(key),
		};
	});
}

export async function setSavingGoal(
	userId: string,
	key: string,
	goalId: string | null,
): Promise<boolean> {
	if (goalId) {
		const goals = await getUserGoals(userId);
		if (!goals.some((g) => g.id === goalId && g.type === "save_toward"))
			return false;
	}
	await db
		.insert(destinations)
		.values({ userId, key, goalId })
		.onConflictDoUpdate({
			target: [destinations.userId, destinations.key],
			set: { goalId, updatedAt: new Date() },
		});
	return true;
}
