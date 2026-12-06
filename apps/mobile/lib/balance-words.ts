import type { Balance } from "@moosa/shared";

// Where the live balance comes from, in words (#270, #307). Pure, so it is
// tested without a screen.

const TIME = new Intl.DateTimeFormat("en-GB", {
	hour: "2-digit",
	minute: "2-digit",
	timeZone: "Europe/Budapest",
});
const DAY = new Intl.DateTimeFormat("en-GB", {
	day: "numeric",
	month: "short",
	timeZone: "Europe/Budapest",
});

/** "just now", "2 min ago", "3 h ago", "yesterday", "4 Dec". */
export function agoWords(at: Date, now = new Date()): string {
	const min = Math.floor((now.getTime() - at.getTime()) / 60_000);
	if (min < 1) return "just now";
	if (min < 60) return `${min} min ago`;
	if (DAY.format(at) === DAY.format(now))
		return `${Math.floor(min / 60)} h ago`;
	if (DAY.format(at) === DAY.format(new Date(now.getTime() - 86_400_000)))
		return "yesterday";
	return DAY.format(at);
}

/** Where the balance comes from, in a few words. */
export function sourceLine(b: Balance, now = new Date()): string {
	if (!b.asOf) return "";
	const at = new Date(b.asOf);
	if (b.source === "bank") return `From your bank, synced ${agoWords(at, now)}`;
	const sameDay = DAY.format(at) === DAY.format(now);
	const when = sameDay ? TIME.format(at) : DAY.format(at);
	return `Counted from what you told Moosa, ${when}`;
}
