import { LATEST_SEED, type SeedVersion, seedUser } from "@moosa/db";
import { clearBalance, setBalance } from "./balance/store";
import type { decide } from "./decide";
import { teachAsksFor } from "./money/teach";

const guessFor = (state: {
	shop?: string;
	from?: string;
	payments?: number;
}) =>
	state.shop === "Sarok Bisztró"
		? { fast_food: 0.6, restaurant: 0.3, bars: 0.1 }
		: state.from
			? { paid_back: 0.8, gift: 0.1, other_income: 0.1 }
			: state.payments === 1
				? { entertainment: 0.6, rent: 0.2, transfer: 0.2 }
				: { groceries: 0.6, restaurant: 0.2, transfer: 0.2 };

const seededGuess = (async ({ state, fallback }) => {
	const probabilities = guessFor(state as never);
	const [choice, confidence] = Object.entries(probabilities).sort(
		(a, b) => b[1] - a[1],
	)[0] as [string, number];
	return {
		...fallback,
		category: { type: "choice", choice, confidence, probabilities },
	};
}) as typeof decide;

/** The demo persona's balance when seeded, two days after an 81 000 Ft payday. */
export const DEMO_BALANCE = 96450;

export async function seedDemo(
	userId: string,
	version: SeedVersion = LATEST_SEED,
	now = new Date(),
) {
	const result = await seedUser(userId, now, version);
	if (version === "v2") {
		await teachAsksFor(userId, now, {
			decide: seededGuess,
			aiOn: async () => true,
			isLive: () => false,
		});
		// #270: the persona has told Moosa their balance, so Money and Goals
		// open on a live balance and safe-to-spend, two days after payday.
		await clearBalance(userId);
		await setBalance(userId, DEMO_BALANCE, "HUF", now);
	}
	return result;
}
