import type { DetectedPattern } from "../../src/lib/patterns/types";
import type { RawWindow } from "../../src/lib/review/load";

export const found = (
	over: Partial<DetectedPattern> = {},
): DetectedPattern => ({
	key: "long_weekday:tue:fast_food",
	situation: {
		kind: "long_weekday",
		weekday: "tue",
		timeOfDay: null,
		label: "long Tuesdays",
	},
	category: "fast_food",
	matched: 4,
	of: 5,
	typicalTime: "17:20",
	evidence: [
		{
			date: "2026-12-01",
			transactions: [
				{
					id: "00000000-0000-4000-8000-000000000001",
					money: { amount: "3900", currency: "HUF" },
					merchantRaw: "SECRET BANK STRING 4411",
					merchantName: "Secret Burger",
					category: "fast_food",
					occurredAt: "2026-12-01T16:20:00.000Z",
					source: "bank",
				},
			],
		},
	],
	usualCost: { amount: "3900", currency: "HUF" },
	weeklyCost: { amount: "3874.5", currency: "HUF" },
	...over,
});

export const emptyRaw = (): RawWindow => ({
	transactions: [],
	events: [],
	workouts: [],
	goals: [],
	reflections: [],
});
