import type * as SecureStore from "expo-secure-store";
import {
	parseWeekAnswers,
	serializeWeekAnswers,
	type WeekAnswers,
	weekAnswersStoreKey,
} from "./week";

// Device storage for the weekly check-in answers (see week.ts). The store is
// passed in (expo-secure-store in the app, a stand-in in tests). Every call
// swallows errors: losing the answers only means the card asks again.

export type KeyStore = Pick<
	typeof SecureStore,
	"getItemAsync" | "setItemAsync" | "deleteItemAsync"
>;

export type WeekStore = {
	read: (userId: string, start: string) => Promise<WeekAnswers>;
	write: (userId: string, start: string, answers: WeekAnswers) => Promise<void>;
	clear: (userId: string) => Promise<void>;
};

export function createWeekStore(store: KeyStore): WeekStore {
	// One queue for every call, so a read never overtakes an earlier write
	// (a refresh during a save would read the older answers back) and writes
	// land in the order they were made.
	let last: Promise<unknown> = Promise.resolve();
	function inOrder<T>(task: () => Promise<T>): Promise<T> {
		const run = last.then(task, task);
		last = run.catch(() => {});
		return run;
	}

	return {
		read: (userId, start) =>
			inOrder(async () => {
				try {
					return parseWeekAnswers(
						await store.getItemAsync(weekAnswersStoreKey(userId)),
						start,
					);
				} catch {
					return {};
				}
			}),
		write: (userId, start, answers) =>
			inOrder(async () => {
				try {
					await store.setItemAsync(
						weekAnswersStoreKey(userId),
						serializeWeekAnswers(start, answers),
					);
				} catch {}
			}),
		clear: (userId) =>
			inOrder(async () => {
				try {
					await store.deleteItemAsync(weekAnswersStoreKey(userId));
				} catch {}
			}),
	};
}
