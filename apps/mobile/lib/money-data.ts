import type { MemoryAid } from "@moosa/shared";
import { formatMoney, formatTime, REVIEW_TIME_ZONE } from "./display";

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
