import {
	localDay,
	localMinutes,
	shiftDay,
	weekdayOf,
} from "../patterns/similar";

export function demoMoment(now: Date): Date {
	let date = shiftDay(localDay(now), -1);
	while (weekdayOf(date) !== 2) date = shiftDay(date, -1);
	const winter = new Date(`${date}T17:15:00+01:00`);
	return localMinutes(winter) === 1035
		? winter
		: new Date(`${date}T17:15:00+02:00`);
}
