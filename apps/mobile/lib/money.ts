// Incomes, answers about people and the month's budget (#199).
import type { CounterpartyLabel, Direction } from "@moosa/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { parseResponse } from "hono/client";
import { api } from "./api";
import { authClient } from "./auth-client";

export { aidLines, choicesFor, savingGoalPick } from "./money-data";

import { knowsKey } from "./knows";
import { reviewKey } from "./review";
import { transactionsKey } from "./transactions";

export const moneyKey = ["money"] as const;

const useUser = () => authClient.useSession().data?.user.id;

export function useMoneyIn(date: string | undefined) {
	const userId = useUser();
	return useQuery({
		queryKey: [...moneyKey, "in", userId, date],
		queryFn: () =>
			parseResponse(api.api.money.in.$get({ query: { date: date ?? "" } })),
		enabled: userId !== undefined && date !== undefined,
	});
}

export function useAsks() {
	const userId = useUser();
	return useQuery({
		queryKey: [...moneyKey, "ask", userId],
		queryFn: () => parseResponse(api.api.money.ask.$get()),
		enabled: userId !== undefined,
	});
}

export function useCounterpartyOf(transactionId: string | undefined) {
	const userId = useUser();
	return useQuery({
		queryKey: [...moneyKey, "of", userId, transactionId],
		queryFn: () =>
			parseResponse(
				api.api.money.of[":transactionId"].$get({
					param: { transactionId: transactionId ?? "" },
				}),
			),
		enabled: userId !== undefined && transactionId !== undefined,
	});
}

export function useAids(key: string | null) {
	const userId = useUser();
	return useQuery({
		queryKey: [...moneyKey, "aids", userId, key],
		queryFn: () =>
			parseResponse(
				api.api.money.aids[":key"].$get({ param: { key: key ?? "" } }),
			),
		enabled: userId !== undefined && key !== null,
	});
}

export function useBudget() {
	const userId = useUser();
	return useQuery({
		queryKey: [...moneyKey, "budget", userId],
		queryFn: () => parseResponse(api.api.money.budget.$get()),
		enabled: userId !== undefined,
	});
}

export function useSaving() {
	const userId = useUser();
	return useQuery({
		queryKey: [...moneyKey, "saving", userId],
		queryFn: () => parseResponse(api.api.money.saving.$get()),
		enabled: userId !== undefined,
	});
}

function useMoneyChange<T>(fn: (input: T) => Promise<unknown>) {
	const client = useQueryClient();
	return useMutation({
		mutationFn: fn,
		onSettled: () =>
			Promise.all(
				[moneyKey, reviewKey, transactionsKey, knowsKey].map((queryKey) =>
					client.invalidateQueries({ queryKey }),
				),
			),
	});
}

export const useLabel = () =>
	useMoneyChange(({ key, ...json }: CounterpartyLabel & { key: string }) =>
		parseResponse(api.api.money.people[":key"].$put({ param: { key }, json })),
	);

export const useSnooze = () =>
	useMoneyChange(({ key, direction }: { key: string; direction: Direction }) =>
		parseResponse(
			api.api.money.people[":key"].snooze.$post({
				param: { key },
				json: { direction },
			}),
		),
	);

export const useSetBudget = () =>
	useMoneyChange((amount: number | null) =>
		parseResponse(api.api.money.budget.$put({ json: { amount } })),
	);

export const useSetSavingGoal = () =>
	useMoneyChange(({ key, goalId }: { key: string; goalId: string | null }) =>
		parseResponse(
			api.api.money.saving[":key"].$put({ param: { key }, json: { goalId } }),
		),
	);

export const moneyCopy = {
	savingFor: (name: string) => `Which goal is your ${name} for?`,
	notForAGoal: "Not for a goal",
	askTitle: "Who's this?",
	askBody: "Moosa doesn't know these yet. Tell it once and it remembers.",
	outCount: (n: number) => `${n} ${n === 1 ? "payment" : "payments"} to them`,
	inCount: (n: number) => `${n} ${n === 1 ? "payment" : "payments"} from them`,
	countedForNow: "Counted as spending for now.",
	notSpendingHint:
		"Not spending: paying someone back or moving your own money. Left out of your score.",
	noteLabel: "In your words (optional)",
	notePlaceholder: "e.g. my flatmate, we split dinners",
	notNow: "Not now",
	saved: (name: string) => `Got it. Moosa will remember ${name}.`,
	guess: (label: string, why: string) => `Moosa guesses: ${label} (${why})`,
	notSure: "Not sure?",
	dontRemember: "Don't remember",
	aidsFailed: "Moosa couldn't load that.",
	saveFailed: "Moosa couldn't save that. Try again.",
	moneyIn: "Money in",
	unsure: "Who's this?",
	moosaThinks: "Moosa thinks",
	timelineUnknown: "Counted for now · Who's this?",
	knownTitle: "Moosa knows them",
	change: "Change",
	never: "Money in never moves your score.",
};

export const NOTE_MAX = 80;
