/**
 * People's names out of what the user writes in Your days (#268), before
 * any of it reaches the model. The names are the user's own payees who are
 * people (#199): the ones they answered about, and the bank names that read
 * like a person's. Each is replaced with "someone".
 */

import { and, db, eq, inArray, transactions } from "@moosa/db";
import { isBusiness, keyOf, looksLikePerson } from "../categorise/names";
import { hiddenKeys } from "../money/store";

export const SOMEONE = "someone";

const fold = (s: string) =>
	s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** The user's payees who are people, as their names read on the bank side. */
export async function peopleNames(userId: string): Promise<string[]> {
	const [hidden, rows] = await Promise.all([
		hiddenKeys(userId),
		db
			.selectDistinct({
				merchantName: transactions.merchantName,
				merchantRaw: transactions.merchantRaw,
				category: transactions.category,
			})
			.from(transactions)
			.where(
				and(
					eq(transactions.userId, userId),
					inArray(transactions.source, ["bank", "import"]),
				),
			),
	]);
	const names = new Set<string>();
	for (const r of rows) {
		const name = r.merchantName ?? r.merchantRaw;
		const answered = hidden.has(keyOf(r));
		if (isBusiness(r, answered)) continue;
		if (answered || (r.category === null && looksLikePerson(name)))
			names.add(name);
	}
	return [...names];
}

/** Every word of the names, folded; short ones match whole, longer ones as a word start ("Annával"). */
function nameWords(names: readonly string[]): string[] {
	const words = new Set<string>();
	for (const n of names)
		for (const w of fold(n).split(/[^\p{L}]+/u))
			if (w.length >= 3) words.add(w);
	return [...words];
}

/** The text with each of the names (or any word of one) replaced by "someone". */
export function maskNames(text: string, names: readonly string[]): string {
	const words = nameWords(names);
	if (!words.length) return text;
	const masked = text.replace(/[\p{L}\p{M}]+/gu, (token) => {
		const t = fold(token);
		const hit = words.some((w) => (w.length >= 4 ? t.startsWith(w) : t === w));
		return hit ? SOMEONE : token;
	});
	// "Kovács Anna" is one person.
	return masked.replace(/\bsomeone(\s+someone\b)+/g, SOMEONE);
}

/** A shop or person name the model may see: digit words dropped, a person's name masked. */
export function safeMerchant(
	name: string,
	names: readonly string[],
): string | null {
	const words = name
		.split(/\s+/)
		.filter((w) => w && !/\d/.test(w))
		.join(" ");
	if (!words) return null;
	if (looksLikePerson(words)) return SOMEONE;
	return maskNames(words, names);
}
