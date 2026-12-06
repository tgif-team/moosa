import { db } from "@moosa/db";
import type { MemoryAid, MemoryAids } from "@moosa/shared";
import { history } from "../import/history";
import { localDay } from "../patterns/similar";
import { keyOf } from "./names";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

const CITIES = [
	"Budaörs",
	"Debrecen",
	"Szeged",
	"Pécs",
	"Győr",
	"Miskolc",
	"Nyíregyháza",
	"Kecskemét",
	"Székesfehérvár",
	"Wien",
	"London",
];

const fold = (s: string) =>
	s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

const ROMAN = ["", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX"];
const toRoman = (n: number) =>
	`${"X".repeat(Math.floor(n / 10))}${ROMAN[n % 10]}`;

const BUDAPEST = /\b(?:budapest|bp)\b\.?(?:\s*(\d{1,2}|[ivx]{1,5})\b)?/;

export function placeOf(raw: string): string | null {
	const text = fold(raw);
	const bp = BUDAPEST.exec(text);
	if (bp) {
		const d = bp[1];
		if (!d) return "Budapest";
		const n = /^\d/.test(d) ? Number(d) : fromRoman(d);
		return n && n >= 1 && n <= 23 ? `Budapest ${toRoman(n)}` : "Budapest";
	}
	return CITIES.find((c) => new RegExp(`\\b${fold(c)}\\b`).test(text)) ?? null;
}

function fromRoman(s: string): number {
	const v = { i: 1, v: 5, x: 10 } as const;
	let total = 0;
	for (let i = 0; i < s.length; i++) {
		const cur = v[s[i] as keyof typeof v];
		const next = v[s[i + 1] as keyof typeof v] ?? 0;
		total += cur < next ? -cur : cur;
	}
	return total;
}

export type AidRow = {
	id: string;
	merchantName: string | null;
	merchantRaw: string;
	amount: string;
	currency: string;
	occurredAt: Date;
	dateOnly: boolean;
	source: string;
};
export type AidEvent = { title: string; startsAt: Date; endsAt: Date };

export function aidsFor(
	key: string,
	rows: AidRow[],
	events: AidEvent[],
): MemoryAid[] {
	return rows
		.filter((r) => r.source === "bank" && keyOf(r) === key)
		.sort((a, b) => b.occurredAt.getTime() - a.occurredAt.getTime())
		.slice(0, 3)
		.map((p) => {
			const at = p.occurredAt.getTime();
			const day = localDay(p.occurredAt);
			return {
				id: p.id,
				occurredAt: p.occurredAt.toISOString(),
				dateOnly: p.dateOnly,
				amount: { amount: p.amount, currency: p.currency },
				place: placeOf(p.merchantRaw),
				events: events
					.filter((e) =>
						p.dateOnly
							? localDay(e.startsAt) === day
							: e.startsAt.getTime() < at + HOUR &&
								e.endsAt.getTime() > at - 2 * HOUR,
					)
					.map((e) => ({
						title: e.title,
						startsAt: e.startsAt.toISOString(),
						endsAt: e.endsAt.toISOString(),
					})),
				nearby: rows
					.filter(
						(o) =>
							o.id !== p.id &&
							localDay(o.occurredAt) === day &&
							(p.dateOnly ||
								o.dateOnly ||
								Math.abs(o.occurredAt.getTime() - at) <= 3 * HOUR),
					)
					.sort((a, b) => b.occurredAt.getTime() - a.occurredAt.getTime())
					.slice(0, 4)
					.map((o) => ({
						merchant: o.merchantName ?? o.merchantRaw,
						occurredAt: o.occurredAt.toISOString(),
						dateOnly: o.dateOnly,
						amount: { amount: o.amount, currency: o.currency },
					})),
			};
		});
}

export async function memoryAids(
	userId: string,
	key: string,
): Promise<MemoryAids> {
	const rows = await history(userId);
	const bank = rows.filter((r) => r.source === "bank" && keyOf(r) === key);
	if (!bank.length) return { purchases: [] };
	const newest = bank.slice(-3);
	const lo = new Date((newest[0] as AidRow).occurredAt.getTime() - 2 * DAY);
	const hi = new Date(
		(newest[newest.length - 1] as AidRow).occurredAt.getTime() + 2 * DAY,
	);
	const events = await db.query.calendarEvents.findMany({
		columns: { title: true, startsAt: true, endsAt: true },
		where: (e, { and, eq, gte, lt }) =>
			and(eq(e.userId, userId), lt(e.startsAt, hi), gte(e.endsAt, lo)),
	});
	return { purchases: aidsFor(key, rows, events) };
}
