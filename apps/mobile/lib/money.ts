// Incomes, answers about people and the month's budget (#199).
import type {
	Direction,
	QuestionAnswer,
	TeachAnswer,
	TeachSubject,
} from "@moosa/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { parseResponse } from "hono/client";
import { api } from "./api";
import { authClient } from "./auth-client";

export { aidLines, savingGoalPick } from "./money-data";

import { goalsKey } from "./goals";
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

export function useMoneyQuestions() {
	const userId = useUser();
	return useQuery({
		queryKey: [...moneyKey, "questions", userId],
		queryFn: () => parseResponse(api.api.money.questions.$get()),
		enabled: userId !== undefined,
	});
}

function useMoneyChange<T, R>(
	fn: (input: T) => Promise<R>,
	extra: readonly (readonly string[])[] = [],
) {
	const client = useQueryClient();
	return useMutation({
		mutationFn: fn,
		onSettled: () =>
			Promise.all(
				[moneyKey, reviewKey, transactionsKey, knowsKey, ...extra].map(
					(queryKey) => client.invalidateQueries({ queryKey }),
				),
			),
	});
}

/** One shop, person or payer's card (#235), answered or not. */
export function useTeach(key: string | undefined, direction: Direction) {
	const userId = useUser();
	return useQuery({
		queryKey: [...moneyKey, "teach", userId, direction, key],
		queryFn: () =>
			parseResponse(
				api.api.money.teach[":direction"][":key"].$get({
					param: { direction, key: key ?? "" },
				}),
			),
		enabled: userId !== undefined && key !== undefined,
	});
}

/** An answer, the user's own words, or both, for every payment with them. */
export const useAnswer = () =>
	useMoneyChange(({ key, ...json }: TeachAnswer & { key: string }) =>
		parseResponse(api.api.money.people[":key"].$put({ param: { key }, json })),
	);

/** Undo: the answer is forgotten and the question comes back. */
export const useForget = () =>
	useMoneyChange(({ key, direction }: { key: string; direction: Direction }) =>
		parseResponse(
			api.api.money.people[":key"].$delete({
				param: { key },
				query: { direction },
			}),
		),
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

export const useAnswerQuestion = () =>
	useMoneyChange(
		({ id, answer }: { id: string } & QuestionAnswer) =>
			parseResponse(
				api.api.money.questions[":id"].$post({
					param: { id },
					json: { answer },
				}),
			),
		[goalsKey],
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
	notSure: "Not sure?",
	dontRemember: "Don't remember",
	aidsFailed: "Moosa couldn't load that.",
	moneyIn: "Money in",
	knownTitle: "What it was",
	change: "Change",
	/** On a row Moosa can't place yet; tapping it opens the card. */
	rowAsk: "What was this?",
};

/**
 * The "what was this?" card (#235). Voice: docs/DESIGN.md, calm and short.
 * Nothing here explains how the score works: that lives in its breakdown.
 */
export const questionCopy = {
	fine: "That's fine",
	later: "Later",
	failed: "That didn't save. Check your connection and try again.",
} as const;

export const teachCopy = {
	captionShop: "What was this?",
	captionPerson: "Who's this?",
	/** "1 of 3" over the card while more wait. */
	step: (at: number, of: number) => `${at} of ${of}`,
	payments: (n: number, direction: Direction) =>
		direction === "in"
			? n === 1
				? "Sent you"
				: `${n} payments to you`
			: n === 1
				? "1 payment"
				: `${n} payments`,
	guess: (reason: string) =>
		`Moosa's guess: ${reason.charAt(0).toLowerCase()}${reason.slice(1)}`,
	somethingElse: "Something else",
	wordsLabel: "In your words (optional)",
	wordsPlaceholder: (subject: TeachSubject, direction: Direction) =>
		direction === "in"
			? "e.g. Anna paid me back for dinner"
			: subject === "person"
				? "e.g. my half of the ski trip"
				: "e.g. protein for the gym",
	done: "Done",
	notNow: "Not now",
	filed: (label: string, byMoosa: boolean) =>
		byMoosa ? `Filed as ${label}, from your words.` : `Filed as ${label}.`,
	remember: (name: string, subject: TeachSubject) =>
		subject === "person"
			? `Moosa will use this for every payment with ${name}.`
			: `Moosa will remember ${name}.`,
	undo: "Undo",
	wordsKept: "Your words are saved. Pick one if it fits.",
	saveFailed: "That didn't save. Check your connection and try again.",
	undoFailed: "That didn't undo. Try again.",
	loadFailed: "Moosa couldn't load this. Check your connection and try again.",
	retry: "Try again",
	charsLeft: (n: number) => `${n} left`,
} as const;

export { NOTE_MAX } from "@moosa/shared";
