import type { MoosaViewing } from "./moosa-viewing";

// Ready-made first questions for an empty conversation (#236), picked for the
// screen Moosa was opened from. Every one is something Moosa can answer from
// the user's own data (#224): a day's score, a limit's room, a lookup of
// purchases at a shop, pauses, patterns, or what was behind a purchase.

export const STARTERS_MAX = 3;

export function startersFor(
	viewing: MoosaViewing | null,
	general: string[],
): string[] {
	const own: string[] = [];
	switch (viewing?.screen) {
		case "purchase":
			own.push("This one was planned", "How often do I buy there?");
			break;
		case "goals":
			own.push("How am I doing on my goals?", "Change one of my goals");
			break;
		case "days":
			own.push("What keeps repeating in my spending?");
			break;
		case "money":
			own.push("How much did I spend this month?");
			break;
		case "pauses":
			own.push("What did I write at my last pauses?");
			break;
		case "week":
			own.push("How did this week go?");
			break;
		case "day":
			own.push(
				`Why did ${/^(yesterday|today)$/i.test(viewing.label) ? viewing.label.toLowerCase() : viewing.label} score the way it did?`,
			);
			break;
	}
	const out = [...own];
	for (const g of general) {
		if (out.length >= STARTERS_MAX) break;
		if (!out.some((o) => o.toLowerCase() === g.toLowerCase())) out.push(g);
	}
	return out.slice(0, STARTERS_MAX);
}

/** "Péter Péntek" as "Péter"; nothing without a name. */
export function firstName(name: string | null | undefined): string | null {
	const first = name?.trim().split(/\s+/)[0];
	return first ? first : null;
}

export function greeting(name: string | null): string {
	return `${name ? `Hi ${name}. ` : ""}Ask me about your money and your days, or tell me what to change.`;
}
