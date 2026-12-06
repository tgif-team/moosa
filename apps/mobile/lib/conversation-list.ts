import type { MoosaViewing } from "./moosa-viewing";

// The conversations list's logic (#263), kept free of React Native so it
// can be tested on its own.

export type Conversation = {
	id: string;
	title: string | null;
	preview: string | null;
	screen: string | null;
	label: string | null;
	lastAt: string;
};

/**
 * Which conversation opening Moosa lands in (D2): the latest one, if it is
 * under 30 minutes old and about the same thing (or no chip at all), else a
 * new one. `fresh` (touch and hold on the Moosa button) always starts anew.
 */
export function resumeTarget(
	list: Conversation[],
	about: MoosaViewing | null,
	now: number,
	fresh = false,
): string | null {
	if (fresh) return null;
	const latest = list[0];
	if (!latest) return null;
	if (now - Date.parse(latest.lastAt) > RESUME_MS) return null;
	if (!about) return latest.id;
	return latest.screen === about.screen && latest.label === about.label
		? latest.id
		: null;
}

/** Opening Moosa picks the latest conversation up only within this time. */
export const RESUME_MS = 30 * 60_000;

export type ListGroup = "Today" | "Yesterday" | "Previous 7 days" | "Older";

function dayStart(t: number): number {
	const d = new Date(t);
	d.setHours(0, 0, 0, 0);
	return d.getTime();
}

/** ChatGPT-style groups, in the phone's own day. */
export function groupOf(iso: string, now: number): ListGroup {
	const t = Date.parse(iso);
	const today = dayStart(now);
	if (t >= today) return "Today";
	const yesterday = dayStart(today - 1);
	if (t >= yesterday) return "Yesterday";
	if (t >= dayStart(today - 7 * 86_400_000)) return "Previous 7 days";
	return "Older";
}

export function grouped(
	list: Conversation[],
	now: number,
): { group: ListGroup; items: Conversation[] }[] {
	const out: { group: ListGroup; items: Conversation[] }[] = [];
	for (const c of list) {
		const g = groupOf(c.lastAt, now);
		const last = out.at(-1);
		if (last?.group === g) last.items.push(c);
		else out.push({ group: g, items: [c] });
	}
	return out;
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = [
	"Jan",
	"Feb",
	"Mar",
	"Apr",
	"May",
	"Jun",
	"Jul",
	"Aug",
	"Sep",
	"Oct",
	"Nov",
	"Dec",
];

/** "Now", "12 min", "14:05", "Yesterday", "Tue", "3 Dec". */
export function listTime(iso: string, now: number): string {
	const t = Date.parse(iso);
	const mins = Math.floor((now - t) / 60_000);
	if (mins < 1) return "Now";
	if (mins < 60) return `${mins} min`;
	const g = groupOf(iso, now);
	const d = new Date(t);
	if (g === "Today")
		return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
	if (g === "Yesterday") return "Yesterday";
	if (g === "Previous 7 days") return WEEKDAYS[d.getDay()] as string;
	return `${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

/** D8: the retention line under the list and in Settings. */
export const KEPT_LINE =
	"Moosa keeps your last 10 conversations, or 14 days, whichever is more.";

/** How long the Undo toast waits before a delete really happens. */
export const UNDO_MS = 5_000;
