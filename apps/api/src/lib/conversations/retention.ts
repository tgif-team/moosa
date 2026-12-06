// How long Moosa conversations are kept (#263, decided by Péter on 6 Dec):
// a conversation stays while it is one of the user's 10 newest OR was used in
// the last 14 days, whichever keeps more. A conversation nobody wrote in is
// dropped after an hour (it was only opened).

export const KEEP_NEWEST = 10;
export const KEEP_DAYS = 14;
export const EMPTY_GRACE_MS = 60 * 60_000;
const DAY_MS = 86_400_000;

export type Kept = { id: string; createdAt: Date; lastAt: Date | null };

/** The ids to delete now, oldest rules first; the rest are kept. */
export function expiredIds(rows: Kept[], now: Date): string[] {
	const out: string[] = [];
	const used = rows
		.filter((r) => r.lastAt !== null)
		.sort(
			(a, b) => (b.lastAt as Date).getTime() - (a.lastAt as Date).getTime(),
		);
	const since = now.getTime() - KEEP_DAYS * DAY_MS;
	used.forEach((r, i) => {
		if (i >= KEEP_NEWEST && (r.lastAt as Date).getTime() < since)
			out.push(r.id);
	});
	for (const r of rows)
		if (
			r.lastAt === null &&
			now.getTime() - r.createdAt.getTime() > EMPTY_GRACE_MS
		)
			out.push(r.id);
	return out;
}
