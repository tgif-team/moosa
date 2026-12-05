import * as SecureStore from "expo-secure-store";
import {
	parseWeekAnswers,
	serializeWeekAnswers,
	type WeekAnswers,
	weekAnswersStoreKey,
} from "./week";

// Device storage for the weekly check-in answers (see week.ts). Every call
// swallows errors: losing the answers only means the card asks again.

export async function readWeekAnswers(
	userId: string,
	start: string,
): Promise<WeekAnswers> {
	try {
		return parseWeekAnswers(
			await SecureStore.getItemAsync(weekAnswersStoreKey(userId)),
			start,
		);
	} catch {
		return {};
	}
}

export async function writeWeekAnswers(
	userId: string,
	start: string,
	answers: WeekAnswers,
): Promise<void> {
	try {
		await SecureStore.setItemAsync(
			weekAnswersStoreKey(userId),
			serializeWeekAnswers(start, answers),
		);
	} catch {}
}

export async function clearWeekAnswers(userId: string): Promise<void> {
	try {
		await SecureStore.deleteItemAsync(weekAnswersStoreKey(userId));
	} catch {}
}
