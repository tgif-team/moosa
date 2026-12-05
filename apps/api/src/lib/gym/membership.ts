import type { Money } from "@moosa/shared";

// A gym membership read from the purchases (#145, Péter's point 6). A
// recurring gym payment means the user *might* train, nothing more: this
// never marks a day as a training day. Training days come only from the
// user ("Trained today") or a recorded workout.

export type MembershipPurchase = {
	amount: string;
	currency: string;
	merchantName: string | null;
	merchantRaw: string;
	category: string | null;
	occurredAt: Date;
};

export type GymMembership = {
	potentiallyTrains: boolean;
	/** The gym's name as the purchases show it. */
	merchant: string | null;
	/** The usual payment (the median), in its own currency. */
	monthlyCost: Money | null;
};

export const NO_MEMBERSHIP: GymMembership = {
	potentiallyTrains: false,
	merchant: null,
	monthlyCost: null,
};

/** Whole words, after folding accents and case. */
export const GYM_WORDS = [
	"gym",
	"gyms",
	"fitness",
	"fitnesz",
	"edzoterem",
	"crossfit",
	"allyoucanmove",
	"all you can move",
	"sportmax",
	"sport club",
	"sportclub",
	"yoga",
	"joga",
	"pilates",
	"boulder",
	"bouldering",
	"climbing",
	"maszoterem",
];
export const GYM_CATEGORIES = ["gym", "fitness", "sport", "sports"];

/** "Roughly monthly": consecutive payments this many days apart. */
const MIN_GAP_DAYS = 24;
const MAX_GAP_DAYS = 38;
/** The same price each time, within this share of the usual. */
const AMOUNT_TOLERANCE = 0.2;
const MIN_PAYMENTS = 2;
/** A membership whose last payment is older than this has lapsed. */
const LAPSED_AFTER_DAYS = 45;
const DAY_MS = 86_400_000;

const fold = (s: string) =>
	s
		.normalize("NFD")
		.replace(/[̀-ͯ]/g, "")
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, " ")
		.trim();

const hasGymWord = (text: string) => {
	const padded = ` ${fold(text)} `;
	return GYM_WORDS.some((w) => padded.includes(` ${w} `));
};

/** The same merchant across payments: its name, or the raw text without digits. */
const merchantKey = (p: MembershipPurchase) =>
	fold(p.merchantName ?? p.merchantRaw)
		.replace(/[0-9]+/g, " ")
		.replace(/\s+/g, " ")
		.trim();

const median = (xs: number[]) => {
	const s = [...xs].sort((a, b) => a - b);
	const mid = Math.floor(s.length / 2);
	return s.length % 2
		? (s[mid] as number)
		: ((s[mid - 1] as number) + (s[mid] as number)) / 2;
};

function isGym(p: MembershipPurchase): boolean {
	const category = p.category ? fold(p.category) : "";
	return (
		GYM_CATEGORIES.includes(category) ||
		hasGymWord(`${p.merchantName ?? ""} ${p.merchantRaw}`)
	);
}

/** The latest run of roughly monthly, same-price payments in one list. */
function monthlyRun(list: MembershipPurchase[]): MembershipPurchase[] {
	const sorted = [...list].sort(
		(a, b) => a.occurredAt.getTime() - b.occurredAt.getTime(),
	);
	// Walk back from the newest payment while the gaps stay monthly.
	const run: MembershipPurchase[] = [];
	for (let i = sorted.length - 1; i >= 0; i--) {
		const p = sorted[i] as MembershipPurchase;
		const next = run[0];
		if (!next) {
			run.unshift(p);
			continue;
		}
		const gap = (next.occurredAt.getTime() - p.occurredAt.getTime()) / DAY_MS;
		// Two payments days apart (a day pass, a drink at the bar) are not a
		// second month; skip the extra one rather than breaking the run.
		if (gap < MIN_GAP_DAYS) continue;
		if (gap > MAX_GAP_DAYS) break;
		run.unshift(p);
	}
	return run;
}

/**
 * Finds a recurring gym payment: payments that name a gym (or sit in a gym
 * category) and come from one merchant, roughly monthly, at least twice,
 * at about the same price, the last one recent. Pure.
 */
export function findGymMembership(
	purchases: MembershipPurchase[],
	now: Date = new Date(),
): GymMembership {
	const byMerchant = new Map<string, MembershipPurchase[]>();
	for (const p of purchases) {
		const amount = Math.abs(Number(p.amount));
		if (!Number.isFinite(amount) || amount === 0 || !isGym(p)) continue;
		const key = `${merchantKey(p)}|${p.currency}`;
		byMerchant.set(key, [...(byMerchant.get(key) ?? []), p]);
	}

	let best: { run: MembershipPurchase[]; last: number } | null = null;
	for (const list of byMerchant.values()) {
		const run = monthlyRun(list);
		if (run.length < MIN_PAYMENTS) continue;
		const amounts = run.map((p) => Math.abs(Number(p.amount)));
		const usual = median(amounts);
		if (!amounts.every((a) => Math.abs(a - usual) <= usual * AMOUNT_TOLERANCE))
			continue;
		const last = (run.at(-1) as MembershipPurchase).occurredAt.getTime();
		if (now.getTime() - last > LAPSED_AFTER_DAYS * DAY_MS) continue;
		if (!best || last > best.last) best = { run, last };
	}
	if (!best) return NO_MEMBERSHIP;

	const latest = best.run.at(-1) as MembershipPurchase;
	const usual = median(best.run.map((p) => Math.abs(Number(p.amount))));
	return {
		potentiallyTrains: true,
		merchant: latest.merchantName ?? latest.merchantRaw,
		monthlyCost: {
			amount: String(
				latest.currency === "HUF" ? Math.round(usual) : usual.toFixed(2),
			),
			currency: latest.currency,
		},
	};
}
