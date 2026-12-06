// Cell-level parsing: money amounts, dates and currencies as banks write them.

export const TIME_ZONE = "Europe/Budapest";

const CURRENCY_TOKENS: [RegExp, string][] = [
	[/\bHUF\b|\bFt\.?(?=$|[\s\d-])|\bFT\b|forint/i, "HUF"],
	[/\bEUR\b|€|euro/i, "EUR"],
	[/\bUSD\b|US\$|\$/i, "USD"],
	[/\bGBP\b|£/i, "GBP"],
	[/\bCHF\b/i, "CHF"],
	[/\bCZK\b|Kč/i, "CZK"],
	[/\bPLN\b|zł/i, "PLN"],
	[/\bRON\b/i, "RON"],
];

/** "Ft", "huf", "€" -> ISO code; any other 3-letter code is passed through. */
export function parseCurrency(raw: string): string | null {
	const s = raw.trim();
	if (!s) return null;
	for (const [re, code] of CURRENCY_TOKENS) if (re.test(s)) return code;
	return /^[A-Za-z]{3}$/.test(s) ? s.toUpperCase() : null;
}

export type DecimalMark = "," | ".";

/**
 * Looks at a whole column to learn its decimal mark: a separator followed by
 * one or two digits at the end ("3490,50", "12.5") can only be a decimal mark.
 */
export function detectDecimalMark(values: string[]): DecimalMark | null {
	let comma = 0;
	let point = 0;
	for (const v of values) {
		const s = v.replace(/[^\d.,]/g, "");
		if (/,\d{1,2}$/.test(s)) comma++;
		else if (/\.\d{1,2}$/.test(s)) point++;
	}
	if (!comma && !point) return null;
	return comma >= point ? "," : ".";
}

export type ParsedAmount = { cents: number; currency: string | null };

/**
 * "-3 490,50 Ft", "€12.99", "(1,234.00)", "3.490", "1 234 567" -> signed cents.
 * Thousands separators may be space, NBSP, narrow NBSP, apostrophe, dot or comma.
 */
export function parseAmount(
	raw: string,
	decimalMark: DecimalMark | null = null,
): ParsedAmount | null {
	let s = raw.trim();
	if (!s) return null;
	const currency = parseCurrency(s.replace(/[\d\s.,()+\-−  ']/g, " "));
	s = s
		.replace(/[A-Za-z€$£łč]+\.?/g, "")
		.replace(/[\s  ']/g, "")
		.replace(/−/g, "-")
		// Hungarian "3 490,-" means no decimals, not a trailing minus.
		.replace(/[.,]-$/, "");
	let negative = false;
	if (/^\(.*\)$/.test(s)) {
		negative = true;
		s = s.slice(1, -1);
	}
	if (s.startsWith("-")) {
		negative = !negative;
		s = s.slice(1);
	} else if (s.startsWith("+")) s = s.slice(1);
	if (s.endsWith("-")) {
		negative = !negative;
		s = s.slice(0, -1);
	}
	if (!/^[\d.,]+$/.test(s) || !/\d/.test(s)) return null;

	const commas = (s.match(/,/g) ?? []).length;
	const points = (s.match(/\./g) ?? []).length;
	let mark: DecimalMark | null = null;
	if (commas && points)
		mark = s.lastIndexOf(",") > s.lastIndexOf(".") ? "," : ".";
	else if (commas === 1 || points === 1) {
		const sep: DecimalMark = commas ? "," : ".";
		const tail = s.length - s.indexOf(sep) - 1;
		if (decimalMark) mark = decimalMark === sep ? sep : null;
		// One separator followed by exactly 3 digits reads as thousands ("3.490").
		else mark = tail === 3 ? null : sep;
	}
	const thousands = mark === "," ? "." : mark === "." ? "," : null;
	let intPart = s;
	let frac = "";
	if (mark) {
		const at = s.lastIndexOf(mark);
		intPart = s.slice(0, at);
		frac = s.slice(at + 1);
	}
	intPart = thousands
		? intPart.split(thousands).join("")
		: intPart.replace(/[.,]/g, "");
	if (!/^\d*$/.test(intPart) || !/^\d*$/.test(frac) || frac.length > 4)
		return null;
	const cents =
		Number(intPart || "0") * 100 + Math.round(Number(`0.${frac || "0"}`) * 100);
	if (!Number.isFinite(cents)) return null;
	return { cents: negative ? -cents : cents, currency };
}

export type DateOrder = "dmy" | "mdy";
export type ParsedDate = { date: string; time: string | null };

const pad = (n: number) => String(n).padStart(2, "0");

function validDate(y: number, m: number, d: number) {
	if (y < 1990 || y > 2100 || m < 1 || m > 12 || d < 1) return null;
	const probe = new Date(Date.UTC(y, m - 1, d));
	if (probe.getUTCMonth() !== m - 1) return null;
	return `${y}-${pad(m)}-${pad(d)}`;
}

const TIME = String.raw`(?:[ T]+(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?\s*(Z|[+-]\d{2}:?\d{2})?)?`;
const YMD = new RegExp(
	String.raw`^(\d{4})\s*[-./]\s*(\d{1,2})\s*[-./]\s*(\d{1,2})\.?${TIME}$`,
);
const COMPACT = /^(\d{4})(\d{2})(\d{2})$/;
const XYZ = new RegExp(
	String.raw`^(\d{1,2})[./-](\d{1,2})[./-](\d{4})\.?${TIME}$`,
);

/** For "03/04/2026" style columns: day-first unless the column proves otherwise. */
export function detectDateOrder(values: string[]): DateOrder {
	let first = false;
	let second = false;
	for (const v of values) {
		const m = XYZ.exec(v.trim());
		if (!m) continue;
		if (Number(m[1]) > 12) first = true;
		if (Number(m[2]) > 12) second = true;
	}
	return second && !first ? "mdy" : "dmy";
}

/** Budapest wall-clock parts of an instant. */
// One formatter for every call: building it is the slow part (#224).
const localFormat = new Intl.DateTimeFormat("en-CA", {
	timeZone: TIME_ZONE,
	year: "numeric",
	month: "2-digit",
	day: "2-digit",
	hour: "2-digit",
	minute: "2-digit",
	hourCycle: "h23",
});

function localParts(instant: Date): ParsedDate {
	const parts = localFormat.formatToParts(instant);
	const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "00";
	return {
		date: `${get("year")}-${get("month")}-${get("day")}`,
		time: `${get("hour")}:${get("minute")}`,
	};
}

function withTime(
	date: string,
	h?: string,
	min?: string,
	zone?: string,
): ParsedDate | null {
	if (h === undefined || min === undefined) return { date, time: null };
	const hour = Number(h);
	const minute = Number(min);
	if (hour > 23 || minute > 59) return null;
	const time = `${pad(hour)}:${pad(minute)}`;
	if (!zone) return { date, time };
	const offset =
		zone === "Z" ? "Z" : zone.replace(/^([+-]\d{2})(\d{2})$/, "$1:$2");
	return localParts(new Date(`${date}T${time}:00${offset}`));
}

/**
 * ISO ("2026-10-03", "2026-10-03 14:22:05", "2026-10-03T12:22:05Z"),
 * Hungarian ("2026.10.03.", "2026. 10. 03. 14:22"), compact ("20261003") and
 * "03/10/2026" / "03.10.2026". Times are Budapest wall-clock unless an offset is given.
 */
export function parseDate(
	raw: string,
	order: DateOrder = "dmy",
): ParsedDate | null {
	const s = raw.trim();
	let m = YMD.exec(s);
	if (m) {
		const date = validDate(Number(m[1]), Number(m[2]), Number(m[3]));
		return date ? withTime(date, m[4], m[5], m[7]) : null;
	}
	m = COMPACT.exec(s);
	if (m) {
		const date = validDate(Number(m[1]), Number(m[2]), Number(m[3]));
		return date ? { date, time: null } : null;
	}
	m = XYZ.exec(s);
	if (m) {
		const [a, b] = [Number(m[1]), Number(m[2])];
		const date =
			order === "mdy"
				? validDate(Number(m[3]), a, b)
				: validDate(Number(m[3]), b, a);
		return date ? withTime(date, m[4], m[5], m[7]) : null;
	}
	return null;
}

/** Budapest wall-clock date and time -> instant (DST-safe). */
export function toInstant(date: string, time: string): Date {
	const guess = new Date(`${date}T${time}:00Z`);
	const offset = new Intl.DateTimeFormat("en-US", {
		timeZone: TIME_ZONE,
		timeZoneName: "longOffset",
	})
		.formatToParts(guess)
		.find((p) => p.type === "timeZoneName")
		?.value.replace("GMT", "");
	return new Date(`${date}T${time}:00${offset || "+00:00"}`);
}

export const localDay = (instant: Date) => localParts(instant).date;
export const localTime = (instant: Date) => localParts(instant).time as string;
