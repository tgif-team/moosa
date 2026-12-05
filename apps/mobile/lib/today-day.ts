import type { ReviewTodayResponse, TodayResponse } from "@moosa/shared";

export function dayFrom(
	data: ReviewTodayResponse | undefined,
	date: string,
): TodayResponse | undefined {
	return data?.days.find((day) => day.date === date);
}
