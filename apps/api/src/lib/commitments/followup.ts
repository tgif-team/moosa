import {
	type ContributorKey,
	goalSubjectWords,
	type ScoreContributorDetail,
} from "@moosa/shared";
import { formatMoney } from "../money";
import type { InsightStep } from "../score/index";
import type { NamedPurchase } from "../score/insight";

/**
 * The next day's follow-up on a ticked step (#266), pure: did it happen,
 * worked out from the day's purchases where the data can tell, and the
 * line Moosa says about it. Never a guilt word (docs/DESIGN.md, Voice):
 * a missed step is "not this time", and a kept one says what it earned.
 */

/**
 * The engine's step as stored with the answer (text included); "free" when
 * the step on screen had no engine step behind it (the AI's own wording).
 */
export type StoredStep =
	| InsightStep
	| { kind: "free"; text: string; contributor: null };

const LABELS: Record<ContributorKey, string> = {
	goals: "Goals",
	spending_rhythm: "Spending rhythm",
	conscious_choices: "Conscious choices",
	day_fit: "Day fit",
};

/** What the user said they'd do, after "you said you'd". */
export function promiseWords(step: StoredStep, currency: string): string {
	switch (step.kind) {
		case "wait":
			return `let ${step.merchant} wait a day`;
		case "decide_before":
			return `decide on ${step.merchant} before ${step.hour}:00`;
		case "plan_morning":
			return `plan ${step.merchant} in the morning`;
		case "under":
			return `keep ${goalSubjectWords(step.subject)} under ${formatMoney(step.amount, currency)}`;
		case "day_off":
			return `give ${goalSubjectWords(step.subject)} a day off`;
		case "swap":
			return `go for ${step.prefer} over ${step.avoid}`;
		case "free":
			return step.text
				.replace(/[.!]+$/, "")
				.replace(/^./, (c) => c.toLowerCase());
	}
}

export type DayCheck = {
	purchases: NamedPurchase[];
	contributors: ScoreContributorDetail[];
};

/** Kept, missed, or the data can't tell. */
export function outcomeOf(
	step: StoredStep,
	day: DayCheck,
): "kept" | "missed" | "unclear" {
	const at = (name: string) =>
		day.purchases.filter((p) => p.name.toLowerCase() === name.toLowerCase());
	switch (step.kind) {
		case "wait":
			return at(step.merchant).length === 0 ? "kept" : "missed";
		case "decide_before":
			return at(step.merchant).some((p) => p.night) ? "missed" : "kept";
		case "plan_morning":
			// Not bought at all is kept; bought, only the user knows if it was planned.
			return at(step.merchant).length === 0 ? "kept" : "unclear";
		case "under": {
			const spent = day.purchases
				.filter((p) => p.category === step.subject)
				.reduce((s, p) => s + p.amount, 0);
			return spent <= step.amount ? "kept" : "missed";
		}
		case "day_off":
			return day.purchases.some((p) => p.category === step.subject)
				? "missed"
				: "kept";
		case "swap":
		case "free":
			return "unclear";
	}
}

/** "Yesterday", "On Thursday". */
export function dayWord(forDate: string, today: string): string {
	const yesterday = new Date(`${today}T12:00:00Z`);
	yesterday.setUTCDate(yesterday.getUTCDate() - 1);
	if (forDate === yesterday.toISOString().slice(0, 10)) return "Yesterday";
	const weekday = new Intl.DateTimeFormat("en-GB", {
		weekday: "long",
		timeZone: "UTC",
	}).format(new Date(`${forDate}T12:00:00Z`));
	return `On ${weekday}`;
}

/**
 * The follow-up line. `said` is the user's own answer when the data
 * couldn't tell; `before` is the step's part on the day it came from.
 */
export function followupLine(args: {
	step: StoredStep;
	currency: string;
	day: DayCheck;
	before: number | null;
	forDate: string;
	today: string;
	said: "yes" | "not_this_time" | null;
}): {
	text: string;
	outcome: "kept" | "missed" | "unclear";
	ask: boolean;
	gain: number | null;
} {
	const { step, day, said } = args;
	const promise = promiseWords(step, args.currency);
	const opener = `${dayWord(args.forDate, args.today)} you said you'd ${promise}.`;
	const fromData = outcomeOf(step, day);
	const outcome =
		fromData !== "unclear"
			? fromData
			: said === "yes"
				? "kept"
				: said === "not_this_time"
					? "missed"
					: "unclear";
	if (outcome === "unclear")
		return { text: `${opener} Did you?`, outcome, ask: true, gain: null };
	if (outcome === "missed")
		return {
			text: `${opener} Not this time, and that's okay. Moosa will keep it in mind.`,
			outcome,
			ask: false,
			gain: null,
		};
	const after =
		step.contributor === null
			? null
			: (day.contributors.find((c) => c.key === step.contributor)?.value ??
				null);
	const gain =
		after !== null && args.before !== null && after - args.before >= 1
			? Math.round(after - args.before)
			: null;
	const did = said === "yes" ? "Nice work" : "You did";
	return {
		text:
			gain && step.contributor
				? `${opener} ${did}: +${gain} on ${LABELS[step.contributor]}.`
				: `${opener} ${did}.`,
		outcome,
		ask: false,
		gain,
	};
}
