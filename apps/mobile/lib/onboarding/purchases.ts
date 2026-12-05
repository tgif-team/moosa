import type { HabitSummary, TypicalSpending } from "@moosa/shared";
import { formatDate, formatMoney } from "../display";

// Pure helpers for "Your purchases": the "here is what we found" summary,
// the typical-spending pre-fill, and friendly errors. Never raw rows.

/** The file the user picked, as far as the checks here need it. */
export type PickedFile = { name: string; size?: number | null };

/** Same cap as the shared IMPORT_LIMITS, checked before reading the file. */
export const MAX_IMPORT_BYTES = 2 * 1024 * 1024;

export function pickedFileError(file: PickedFile): string | null {
	if (!/\.(csv|txt)$/i.test(file.name))
		return "That doesn't look like a CSV file. You could export one from your bank's app or website.";
	if (file.size != null && file.size > MAX_IMPORT_BYTES)
		return "That file is over 2 MB. You could export a shorter period, for example the last 3 months.";
	return null;
}

/** "about 3 months", "5 weeks", "12 days". */
export function coveredPhrase(days: number): string {
	if (days >= 56) return `about ${Math.round(days / 30)} months`;
	if (days >= 14) return `${Math.round(days / 7)} weeks`;
	return days === 1 ? "1 day" : `${days} days`;
}

/** "groceries, eating out and transport". */
export function listPhrase(items: readonly string[]): string {
	if (items.length <= 1) return items[0] ?? "";
	return `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
}

export type FoundSummary = {
	headline: string;
	period: string | null;
	topLine: string | null;
	usualMonthly: string | null;
	patterns: string[];
};

/** A monthly figure for display: nearest 1 000 from 20 000 up, else nearest 100. */
export function roundForDisplay(amount: number): number {
	const step = amount >= 20000 ? 1000 : 100;
	return Math.round(amount / step) * step;
}

export function foundSummary(s: HabitSummary): FoundSummary {
	const purchases =
		s.purchases === 1 ? "1 purchase" : `${s.purchases} purchases`;
	// "Other" is not a habit worth naming, the same as the server's patterns.
	const top = s.topCategories
		.filter((c) => c.category !== "other")
		.slice(0, 3)
		.map((c) => c.label.toLowerCase());
	return {
		headline: `We found ${purchases} over ${coveredPhrase(s.daysCovered)}.`,
		period: s.period
			? `${formatDate(s.period.from)} to ${formatDate(s.period.to)}`
			: null,
		topLine: top.length ? `You spend most on ${listPhrase(top)}.` : null,
		usualMonthly:
			s.currency && s.usualMonthlyFlexible > 0
				? formatMoney({
						amount: String(roundForDisplay(s.usualMonthlyFlexible)),
						currency: s.currency,
					})
				: null,
		patterns: s.patterns.slice(0, 3),
	};
}

const RANGES: { key: TypicalSpending; below: number }[] = [
	{ key: "under_50k", below: 50_000 },
	{ key: "50k_100k", below: 100_000 },
	{ key: "100k_150k", below: 150_000 },
	{ key: "150k_250k", below: 250_000 },
	{ key: "250k_400k", below: 400_000 },
	{ key: "400k_plus", below: Number.POSITIVE_INFINITY },
];

/**
 * The typical-spending range an import points to: flexible spend (rent and
 * bills already left out) per month. Only for HUF and enough history.
 */
export function spendingGuess(
	s: Pick<
		HabitSummary,
		"currency" | "usualMonthlyFlexible" | "daysCovered" | "purchases"
	> | null,
): TypicalSpending | null {
	if (!s) return null;
	if (s.currency !== "HUF" || s.purchases === 0 || s.daysCovered < 14)
		return null;
	return RANGES.find((r) => s.usualMonthlyFlexible < r.below)?.key ?? null;
}

/** What to show when an import call fails. A 400 carries the server's words. */
export function importErrorText(status: number, body: unknown): string {
	const error =
		body && typeof body === "object" && "error" in body
			? (body as { error: unknown }).error
			: null;
	if (status === 400 && typeof error === "string" && error) return error;
	if (status === 404)
		return "Importing isn't available on this server yet. You could skip this for now.";
	return "Moosa couldn't read that just now. You could try again, or skip this for now.";
}
