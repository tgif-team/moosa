import type { CategoryGuess } from "@moosa/shared";
import {
	enoughEvidence,
	localDay,
	localMinutes,
	longDays,
	similarDates,
	similarDays,
	weekdayOf,
	weekdayPlural,
} from "../patterns/similar";

export type GuessRow = {
	category: string | null;
	occurredAt: Date;
	amount: string;
	dateOnly: boolean;
	fixedCost: boolean;
};

export type GuessEvent = {
	kind: "class" | "deadline" | "all_day";
	startsAt: Date;
	endsAt: Date;
};

const DAY_MS = 86_400_000;
const WEEKDAYS = [
	"Sunday",
	"Monday",
	"Tuesday",
	"Wednesday",
	"Thursday",
	"Friday",
	"Saturday",
];

function partOfDay(at: Date) {
	const hour = localMinutes(at) / 60;
	if (hour < 12) return "mornings";
	if (hour < 17) return "afternoons";
	if (hour < 21) return "evenings";
	return "nights";
}

export function guessFor(
	unknown: { occurredAt: Date; amount: string; dateOnly: boolean },
	history: GuessRow[],
	events: GuessEvent[],
): CategoryGuess | null {
	const at = unknown.occurredAt;
	const size = Math.abs(Number(unknown.amount));
	const pool = history.filter((h) => {
		const a = Math.abs(Number(h.amount));
		return (
			h.category !== null &&
			!h.fixedCost &&
			h.occurredAt < at &&
			a * 3 >= size &&
			a <= size * 3
		);
	});
	const today = localDay(at);
	const weekday = weekdayOf(today);

	if (!unknown.dateOnly) {
		const s = similarDays({ transactions: pool, events, at });
		if (s.outcome && enoughEvidence(s.matched, s.of))
			return {
				category: s.outcome,
				why: `${s.matched} of your last ${s.of} ${WEEKDAYS[weekday]} ${partOfDay(at)}`,
			};
	}

	const long = longDays(events).has(today);
	const dates = similarDates({
		transactions: pool,
		events,
		today,
		weekday,
		longDay: long,
	});
	const wanted = new Set(dates);
	const days = new Map<string, Set<string>>();
	for (const h of pool) {
		const day = localDay(h.occurredAt);
		if (!wanted.has(day)) continue;
		const set = days.get(h.category as string) ?? new Set<string>();
		set.add(day);
		days.set(h.category as string, set);
	}
	const top = [...days]
		.map(([category, set]) => [category, set.size] as const)
		.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
	if (!top || !enoughEvidence(top[1], dates.length)) return null;
	return {
		category: top[0],
		why: `${top[1]} of your last ${dates.length} ${long ? "long " : ""}${weekdayPlural(weekday)}`,
	};
}

const SAVING =
	/\b(bank|invest\w*|befektet\w*|saving\w*|megtakarit\w*|fund|alap|nyugdij\w*|pension|broker\w*|trading)\b/;

export function savingGuess(
	name: string,
	rows: { amount: string; occurredAt: Date }[],
): CategoryGuess | null {
	const folded = name.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
	if (!SAVING.test(folded) || rows.length < 3) return null;
	const sorted = [...rows].sort(
		(a, b) => a.occurredAt.getTime() - b.occurredAt.getTime(),
	);
	const first = Number(sorted[0]?.amount);
	const monthly = sorted.every((r, i) => {
		if (Number(r.amount) !== first) return false;
		const prev = sorted[i - 1];
		if (!prev) return true;
		const gap = (r.occurredAt.getTime() - prev.occurredAt.getTime()) / DAY_MS;
		return gap >= 25 && gap <= 35;
	});
	return monthly
		? { category: "saved", why: "The same amount every month" }
		: null;
}
