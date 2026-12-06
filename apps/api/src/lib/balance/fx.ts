// Exchange rates for the balance (#270, D2): the European Central Bank's daily
// reference rates through Frankfurter, a free public service. Only currency
// codes are sent, never anything about the user. Kept for 12 hours; when the
// service can't be reached, the last rates stay in use, and without any a
// foreign amount is left out and the total is marked partial.
import type { Rates } from "./math";

const URL_BASE = "https://api.frankfurter.dev/v1/latest";
const KEEP_MS = 12 * 3_600_000;
const TIMEOUT_MS = 3000;

type Table = { at: number; rates: Record<string, number> };
const tables = new Map<string, Table>();

/** The rates into `home`, as a lookup; same-currency is always 1. */
export async function ratesInto(
	home: string,
	needed: Iterable<string>,
	deps: { fetcher?: typeof fetch; now?: number } = {},
): Promise<Rates> {
	const now = deps.now ?? Date.now();
	const want = [...new Set(needed)].filter((c) => c !== home);
	let table = tables.get(home);
	const missing = want.some((c) => table?.rates[c] === undefined);
	if (want.length > 0 && (!table || now - table.at > KEEP_MS || missing)) {
		const fresh = await fetchTable(home, deps.fetcher ?? fetch);
		if (fresh) {
			table = { at: now, rates: fresh };
			tables.set(home, table);
		}
	}
	const rates = table?.rates ?? {};
	return (currency) => (currency === home ? 1 : (rates[currency] ?? null));
}

/** 1 unit of each currency in `home`, or null when the service failed. */
async function fetchTable(
	home: string,
	fetcher: typeof fetch,
): Promise<Record<string, number> | null> {
	try {
		const res = await fetcher(`${URL_BASE}?base=${encodeURIComponent(home)}`, {
			signal: AbortSignal.timeout(TIMEOUT_MS),
		});
		if (!res.ok) return null;
		const body = (await res.json()) as { rates?: Record<string, number> };
		const out: Record<string, number> = {};
		// The service gives 1 home in each currency; the balance needs the other way.
		for (const [code, perHome] of Object.entries(body.rates ?? {}))
			if (perHome > 0) out[code] = 1 / perHome;
		return out;
	} catch {
		return null;
	}
}

/** For tests: forget what was fetched. */
export const forgetRates = () => tables.clear();
