import type { Money } from "@moosa/shared";

// Calendar dates are plain YYYY-MM-DD strings; arithmetic goes through UTC midnight.

const DAY_MS = 86_400_000;

const toUtc = (date: string) => Date.parse(`${date}T00:00:00Z`);

export function addDays(date: string, n: number): string {
	return new Date(toUtc(date) + n * DAY_MS).toISOString().slice(0, 10);
}

/** Whole days from `a` to `b` (b − a). */
export function daysBetween(a: string, b: string): number {
	return Math.round((toUtc(b) - toUtc(a)) / DAY_MS);
}

/** 0 = Monday … 6 = Sunday. */
export function weekdayIndex(date: string): number {
	return (new Date(toUtc(date)).getUTCDay() + 6) % 7;
}

export function daysInMonth(date: string): number {
	const [y, m] = date.split("-").map(Number);
	return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatter(timeZone: string) {
	let f = formatters.get(timeZone);
	if (!f) {
		f = new Intl.DateTimeFormat("en-CA", {
			timeZone,
			year: "numeric",
			month: "2-digit",
			day: "2-digit",
			hour: "2-digit",
			hourCycle: "h23",
		});
		formatters.set(timeZone, f);
	}
	return f;
}

/** The local calendar day and hour of an ISO instant in `timeZone`. */
export function localParts(
	iso: string,
	timeZone: string,
): { date: string; hour: number } {
	const parts = formatter(timeZone).formatToParts(new Date(iso));
	const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "00";
	return {
		date: `${get("year")}-${get("month")}-${get("day")}`,
		hour: Number(get("hour")),
	};
}

export function median(xs: number[]): number | null {
	if (xs.length === 0) return null;
	const s = [...xs].sort((a, b) => a - b);
	const mid = s.length >> 1;
	return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

export const clamp = (x: number, lo: number, hi: number) =>
	Math.min(hi, Math.max(lo, x));

export const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

/** Money as a decimal string, at most 2 decimals, never negative. */
export function toMoney(amount: number, currency: string): Money {
	const v = Math.max(0, Math.round(amount * 100) / 100);
	return { amount: String(Number(v.toFixed(2))), currency };
}

/** Lower case, accents stripped, everything but letters and digits turned into single spaces. */
export function normalise(s: string): string {
	return s
		.normalize("NFD")
		.replace(/[̀-ͯ]/g, "")
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, " ")
		.trim();
}

/** Whether `phrase` appears in `text` as whole words (both normalised). */
export function hasWords(text: string, phrase: string): boolean {
	if (!phrase) return false;
	return ` ${text} `.includes(` ${phrase} `);
}

/** "12,400 Ft" for HUF, "12.5 EUR" otherwise; for reasons and the placeholder insight. */
export function fmtMoney(amount: number, currency: string): string {
	if (currency === "HUF")
		return `${Math.round(amount).toLocaleString("en-US")} Ft`;
	return `${(Math.round(amount * 100) / 100).toLocaleString("en-US")} ${currency}`;
}

export const WEEKDAY_NAMES = [
	"Monday",
	"Tuesday",
	"Wednesday",
	"Thursday",
	"Friday",
	"Saturday",
	"Sunday",
];

/** A spend ratio as a value 0–100 around `neutral`: dead zone, log penalty above, capped bonus below. */
export function ratioValue(
	ratio: number,
	o: {
		neutral: number;
		low: number;
		high: number;
		overSlope: number;
		underCap: number;
		underFullAt: number;
	},
): number {
	if (ratio > o.high)
		return clamp(o.neutral - o.overSlope * Math.log(ratio / o.high), 0, 100);
	if (ratio < o.low) {
		const t = clamp((o.low - ratio) / (o.low - o.underFullAt), 0, 1);
		return o.neutral + o.underCap * t;
	}
	return o.neutral;
}
