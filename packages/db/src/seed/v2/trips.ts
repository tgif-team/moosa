import { addDays, at, localDate } from "../v1/persona";

// The persona's trips (#269): a ski weekend in mid-February with its
// bucket started twelve days ago, and the Balaton weekend three weeks ago
// (the house share and Gergő's payback are already in v2) with what it
// really cost, so forecast against actual shows in one tap.

const weekday = (date: string) => new Date(`${date}T12:00:00Z`).getUTCDay();

type Line = {
	key: "travel" | "stay" | "food" | "pass" | "extras";
	label: string;
	amount: number;
	basis: string | null;
	edited: boolean;
};

const line = (
	key: Line["key"],
	label: string,
	amount: number,
	basis: string,
): Line => ({ key, label, amount, basis, edited: false });

export function buildTrips(now: Date = new Date()) {
	const today = localDate(now);
	// The ski weekend: the first Friday at least 66 days ahead, Friday to Sunday.
	let ahead = 66;
	while (weekday(addDays(today, ahead)) !== 5) ahead++;
	const skiFrom = addDays(today, ahead);
	const skiTo = addDays(skiFrom, 2);
	// The Balaton weekend: the last Saturday and Sunday ending 21 or more days
	// back, so the house share (paid 20 days ago) came after it.
	let back = 21;
	while (weekday(addDays(today, -back)) !== 0) back++;
	const balatonTo = addDays(today, -back);
	const balatonFrom = addDays(balatonTo, -1);

	const ski = {
		id: "v2-trip-ski",
		title: "Skiing in Jasná",
		kind: "ski",
		from: skiFrom,
		to: skiTo,
		lines: [
			line("travel", "Travel", 12_000, "Shared car, there and back"),
			line("stay", "Stay", 24_000, "2 nights × 12 000 Ft, shared flat"),
			line(
				"food",
				"Food",
				18_000,
				"3 days × 6 000 Ft, raised from your last trips",
			),
			line("pass", "Lift pass", 32_000, "2 days × 16 000 Ft"),
		],
		goalId: "v2-goal-ski",
		goalBack: 12,
		asides: [11, 8, 5, 2].map((b) => ({
			date: addDays(today, -b),
			amount: 3_000,
		})),
	};
	const balaton = {
		id: "v2-trip-balaton",
		title: "Balaton weekend",
		kind: "beach",
		from: balatonFrom,
		to: balatonTo,
		lines: [
			line("travel", "Travel", 9_000, "Train or fuel, there and back"),
			line("stay", "Stay", 14_000, "1 night × 14 000 Ft"),
			line("food", "Food", 10_000, "2 days × 5 000 Ft"),
			line("extras", "Beach and extras", 8_000, "2 days × 4 000 Ft"),
		],
	};
	const spent = (
		id: string,
		name: string,
		amount: number,
		date: string,
		time: string,
		category: string,
	) => ({
		id: `v2-balaton-${id}`,
		merchantName: name,
		merchantRaw: name.toUpperCase(),
		amount: String(amount),
		category,
		occurredAt: at(date, time),
	});
	const purchases = [
		spent("train-out", "MÁV", 5_980, balatonFrom, "08:10", "transport"),
		spent("langos", "Lángos Büfé", 2_400, balatonFrom, "12:30", "fast_food"),
		spent(
			"beach",
			"Strandbelépő Füred",
			1_500,
			balatonFrom,
			"13:15",
			"entertainment",
		),
		spent(
			"boat",
			"Vitorlás bérlés",
			4_000,
			balatonFrom,
			"15:40",
			"entertainment",
		),
		spent("fish", "Halsütő", 6_800, balatonFrom, "19:20", "restaurant"),
		spent("pub", "Kakas Kocsma", 3_200, balatonFrom, "22:05", "bars"),
		spent("spar", "Spar Balatonfüred", 3_900, balatonTo, "10:05", "groceries"),
		spent("train-back", "MÁV", 5_980, balatonTo, "17:30", "transport"),
	];
	return {
		ski,
		balaton,
		purchases,
		/** The house share, paid after it: part of the trip. */
		alsoIn: ["v2-balaton"],
	};
}
