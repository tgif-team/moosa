import {
	CHECKIN_FEEL_LABELS,
	CHECKIN_TAG_LABELS,
	type CheckinFeel,
	type CheckinTag,
} from "@moosa/shared";

/**
 * Every line the morning check-in (#66) says, in Moosa's voice
 * (docs/DESIGN.md, Voice): calm, plainly optional, about the day and never
 * about the money. It never says or hints that a mood caused spending.
 */
export const checkinCopy = {
	title: "How did yesterday feel?",
	why: "Just for context. It never changes your score.",
	scale: "How the day felt",
	tags: "What else was it? Up to 3",
	noteLabel: "A line for yourself (optional)",
	notePlaceholder: "A deadline, a long dinner, anything",
	notePrivacy: "Kept with your check-in. Never sent to the AI.",
	saveNote: "Save line",
	done: "Done",
	edit: "Edit",
	saveFailed: "Couldn't save that. Check your connection and tap again.",
} as const;

/** "Yesterday felt rough · tired, stressed". */
export function checkinSummary(feel: CheckinFeel, tags: CheckinTag[]): string {
	const felt = `Yesterday felt ${CHECKIN_FEEL_LABELS[feel].toLowerCase()}`;
	if (!tags.length) return felt;
	return `${felt} · ${tags.map((t) => CHECKIN_TAG_LABELS[t].toLowerCase()).join(", ")}`;
}

/** The tip's label: the morning after, yesterday's "tomorrow" is today. */
export function tipLabel(viewingYesterday: boolean): string {
	return viewingYesterday ? "Try today" : "Try tomorrow";
}
