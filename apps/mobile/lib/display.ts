import type { CreateGoal, Money } from "@moosa/shared";

export type Tier = "good" | "okay" | "low";

const NBSP = " ";

export function scoreTier(score: number): Tier {
	if (score >= 67) return "good";
	if (score >= 40) return "okay";
	return "low";
}

const TIER_LABELS: Record<Tier, string> = {
	good: "on track",
	okay: "mindful",
	low: "heavier day",
};

export function tierLabel(tier: Tier): string {
	return TIER_LABELS[tier];
}

function clamp(n: number, min: number, max: number): number {
	if (Number.isNaN(n)) return min;
	return Math.min(max, Math.max(min, n));
}

export function scoreFraction(score: number): number {
	return clamp(score / 100, 0, 1);
}

export function learningFraction(day: number, total = 7): number {
	return clamp(day / total, 0, 1);
}

function groupThousands(digits: string): string {
	return digits.replace(/\B(?=(\d{3})+(?!\d))/g, NBSP);
}

export function splitMoney(money: Money): { value: string; unit: string } {
	const n = Number(money.amount);
	if (money.currency === "HUF") {
		return { value: groupThousands(String(Math.round(n))), unit: "Ft" };
	}
	const [int, dec] = n.toFixed(2).split(".");
	return { value: `${groupThousands(int)}.${dec}`, unit: money.currency };
}

export function formatMoney(money: Money): string {
	const { value, unit } = splitMoney(money);
	return `${value}${NBSP}${unit}`;
}

export type GoalText = { kind: string; title: string };

const MONTHS = [
	"January",
	"February",
	"March",
	"April",
	"May",
	"June",
	"July",
	"August",
	"September",
	"October",
	"November",
	"December",
];

/** "2027-03-01" to "1 March 2027". Built by hand so no time zone can shift it. */
export function formatDate(iso: string): string {
	const [year, month, day] = iso.split("-").map(Number);
	return `${day} ${MONTHS[(month ?? 1) - 1]} ${year}`;
}

function capitalise(text: string): string {
	return text.charAt(0).toUpperCase() + text.slice(1);
}

/** A goal as one short label and one plain sentence, for cards and lists. */
export function describeGoal(goal: CreateGoal): GoalText {
	switch (goal.type) {
		case "limit":
			return {
				kind: "Limit",
				title: `Up to ${formatMoney(goal.cap)} a ${goal.period} on ${goal.subject}`,
			};
		case "swap":
			return {
				kind: "Swap",
				title: capitalise(
					`${goal.prefer} instead of ${goal.avoid}, ${goal.situation}`,
				),
			};
		case "save_toward":
			return {
				kind: "Saving",
				title: `${formatMoney(goal.target)} by ${formatDate(goal.by)}`,
			};
	}
}
