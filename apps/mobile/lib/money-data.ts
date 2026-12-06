import {
	type CategoryGuess,
	type Direction,
	INCOME_CATEGORIES,
	incomeLabel,
	type MemoryAid,
	PERSON_OUT_CATEGORIES,
} from "@moosa/shared";
import {
	categoryLabel,
	formatMoney,
	formatTime,
	REVIEW_TIME_ZONE,
} from "./display";

export function choicesFor(direction: Direction, guess?: CategoryGuess | null) {
	const list =
		direction === "out"
			? PERSON_OUT_CATEGORIES.map((c) => ({
					category: c as string,
					label: categoryLabel(c),
				}))
			: INCOME_CATEGORIES.map((c) => ({
					category: c as string,
					label: incomeLabel(c),
				}));
	if (!guess) return list;
	const at = list.findIndex((c) => c.category === guess.category);
	const first =
		at >= 0
			? list[at]
			: { category: guess.category, label: categoryLabel(guess.category) };
	return [first, ...list.filter((_, i) => i !== at)];
}

function dayLabel(iso: string): string {
	const p = Object.fromEntries(
		new Intl.DateTimeFormat("en-GB", {
			timeZone: REVIEW_TIME_ZONE,
			weekday: "short",
			day: "numeric",
			month: "short",
		})
			.formatToParts(new Date(iso))
			.map((x) => [x.type, x.value]),
	);
	return `${p.weekday} ${p.day} ${p.month}`;
}

export function aidLines(aid: MemoryAid) {
	const date = dayLabel(aid.occurredAt);
	const when = [
		aid.dateOnly ? date : `${date}, ${formatTime(aid.occurredAt)}`,
		formatMoney(aid.amount),
		aid.place,
	]
		.filter(Boolean)
		.join(" · ");
	const event = aid.events[0];
	return {
		when,
		calendar: event
			? `In your calendar: "${event.title}" (${formatTime(event.startsAt)}–)`
			: null,
		thatDay:
			aid.nearby.length > 0
				? `That day: ${aid.nearby.map((n) => `${n.merchant ?? "Other"} ${formatMoney(n.amount)}`).join(", ")}`
				: null,
	};
}

const wordsOf = (text: string) =>
	text
		.normalize("NFD")
		.replace(/\p{M}/gu, "")
		.toLowerCase()
		.split(/[^\p{L}\p{N}]+/u)
		.filter((w) => w.length >= 3);

export function savingGoalPick(
	name: string,
	goals: { id: string; label: string }[],
): string | null {
	const mine = new Set(wordsOf(name));
	return (
		goals.find((g) => wordsOf(g.label).some((w) => mine.has(w)))?.id ?? null
	);
}
