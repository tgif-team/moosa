// The feed as one flat list (#267): the sticky bar, then per day a header
// and its items, with each item knowing whether it starts or ends its day's
// card. Pure, so the order can be tested.
import type { FeedDay, FeedItem } from "@moosa/shared";

export type FeedRow =
	| { type: "bar"; key: string }
	| { type: "month"; key: string; month: string }
	| { type: "day"; key: string; day: FeedDay }
	| {
			type: "item";
			key: string;
			item: FeedItem;
			first: boolean;
			last: boolean;
	  }
	| { type: "empty"; key: string; text: string };

export function feedRows(
	groups: { month: string | null; days: FeedDay[] }[],
	empty: string,
): FeedRow[] {
	const rows: FeedRow[] = [{ type: "bar", key: "bar" }];
	let any = false;
	groups.forEach((g, gi) => {
		// The first month is named by the tabs; later ones get a quiet divider.
		if (g.month && gi > 0 && g.days.length > 0)
			rows.push({ type: "month", key: `m-${g.month}`, month: g.month });
		for (const day of g.days) {
			any = true;
			rows.push({ type: "day", key: `d-${g.month}-${day.date}`, day });
			day.items.forEach((item, i) => {
				rows.push({
					type: "item",
					key: `i-${item.id}`,
					item,
					first: i === 0,
					last: i === day.items.length - 1,
				});
			});
		}
	});
	if (!any) rows.push({ type: "empty", key: "empty", text: empty });
	return rows;
}

/** "2026-12" → "December", or "December 2025" outside this year. */
export function monthLabel(month: string, today: string): string {
	const names = [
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
	const name = names[Number(month.slice(5, 7)) - 1] as string;
	return month.slice(0, 4) === today.slice(0, 4)
		? name
		: `${name} ${month.slice(0, 4)}`;
}
