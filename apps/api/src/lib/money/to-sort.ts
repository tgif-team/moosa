// Sorting your spending (#317): the payments in a period Moosa still needs a
// word on, each with Moosa's suggestion and the answers to offer.
// Privacy (#199): nothing here calls an AI. Shops get their category from
// their own words (and the shared categoriser, which runs in the background
// and never sees a person's name); people only from the user's own answers.
import {
	and,
	db,
	eq,
	inArray,
	paymentGroups,
	paymentPurposes,
	sql,
	transactions,
} from "@moosa/db";
import type {
	CategoryGuess,
	SortChoice,
	SortReason,
	ToSort,
	ToSortItem,
} from "@moosa/shared";
import { keyOf } from "../categorise/names";
import {
	SHARED_CONFIDENCE,
	type SharedAnswer,
	sharedDetails,
} from "../categorise/shared";
import { categoryByWords } from "../period/categorise";
import type { PeriodTx } from "../period/compute";
import { loadTxs, sortUnsorted } from "../period/load";
import { initialsOf, logoOf } from "../period/logos";
import { suggestPurpose } from "./payment-reads";
import { labelsOf } from "./store";
import { choicesFor, optionLabel } from "./teach";

/** How many answers a row offers before "More". */
export const CHOICES_SHOWN = 4;

export type Own = {
	category: string | null;
	group: { id: string; name: string } | null;
};

/** Why `t` waits for the user, or null when it is sorted. */
export function whyToSort(
	t: Pick<PeriodTx, "category" | "person" | "fixed">,
	opts: {
		own: string | null;
		labelled: boolean;
		shared?: Pick<SharedAnswer, "category" | "confidence">;
	},
): SortReason | null {
	if (opts.own !== null || opts.labelled) return null;
	if (t.person)
		return t.category === null || t.category === "transfer" ? "person" : null;
	if (t.fixed) return null;
	if (t.category === null || t.category === "other") return "unsorted";
	const s = opts.shared;
	if (s && s.category === t.category && s.confidence < SHARED_CONFIDENCE)
		return "guess";
	return null;
}

/**
 * "Just testing" (#317): a payment to a person that wasn't spending at all,
 * the 1 Ft tries. Saved as "Not spending" with those words as its note.
 */
export const TESTING = "testing";
export const TESTING_LABEL = "Just testing";

/** The answers to offer, Moosa's suggestion first, no repeats. */
export function choicesOf(
	person: boolean,
	suggestion: string | null,
): SortChoice[] {
	const subject = person ? "person" : "shop";
	const pool = [...choicesFor("out", subject), ...(person ? [TESTING] : [])];
	const ids = [
		...new Set([suggestion, ...pool].filter((x): x is string => !!x)),
	];
	return ids.map((id) => ({
		id,
		label: id === TESTING ? TESTING_LABEL : optionLabel(id, "out", subject),
	}));
}

/** What a picked answer saves: "Just testing" is "Not spending" with a note. */
export function answerOf(
	category: string | null | undefined,
	note: string | null | undefined,
): { category?: string | null; note?: string | null } {
	if (category !== TESTING)
		return {
			...(category !== undefined && { category }),
			...(note !== undefined && { note }),
		};
	return { category: "transfer", note: note ?? TESTING_LABEL };
}

/**
 * Moosa's suggestion for one waiting payment. People: only from the user's own
 * earlier answers for them. Shops: Moosa's guess, else their words.
 */
export function suggestionFor(
	t: Pick<
		PeriodTx,
		"title" | "category" | "key" | "amount" | "currency" | "person"
	>,
	why: SortReason,
	earlier: Parameters<typeof suggestPurpose>[1],
	shared: Pick<SharedAnswer, "category"> | undefined,
): CategoryGuess | null {
	const own = suggestPurpose(
		{ key: t.key, amount: String(t.amount), currency: t.currency },
		earlier,
		null,
	);
	if (own) return own;
	if (t.person) return null;
	if (why === "guess" && t.category)
		return { category: t.category, why: "Moosa's guess" };
	if (shared?.category && shared.category !== "other")
		return { category: shared.category, why: "Moosa's guess" };
	const words = categoryByWords(t.title);
	return words ? { category: words, why: "From the name" } : null;
}

/** Every payment's own answer (category and group), by transaction id. */
export async function ownAnswers(userId: string): Promise<Map<string, Own>> {
	const rows = await db
		.select({
			id: paymentPurposes.transactionId,
			category: paymentPurposes.category,
			groupId: paymentGroups.id,
			groupName: paymentGroups.name,
		})
		.from(paymentPurposes)
		.leftJoin(paymentGroups, eq(paymentGroups.id, paymentPurposes.groupId))
		.where(
			and(
				eq(paymentPurposes.userId, userId),
				sql`${paymentPurposes.transactionId} is not null`,
			),
		);
	const out = new Map<string, Own>();
	for (const r of rows)
		if (r.id)
			out.set(r.id, {
				category: r.category,
				group:
					r.groupId && r.groupName
						? { id: r.groupId, name: r.groupName }
						: null,
			});
	return out;
}

async function earlierAnswers(userId: string) {
	const rows = await db
		.select({
			merchantName: transactions.merchantName,
			merchantRaw: transactions.merchantRaw,
			amount: transactions.amount,
			currency: transactions.currency,
			occurredAt: transactions.occurredAt,
			category: paymentPurposes.category,
		})
		.from(paymentPurposes)
		.innerJoin(transactions, eq(transactions.id, paymentPurposes.transactionId))
		.where(
			and(
				eq(paymentPurposes.userId, userId),
				sql`${paymentPurposes.category} is not null`,
			),
		);
	return rows.flatMap((r) =>
		r.category ? [{ ...r, key: keyOf(r), category: r.category }] : [],
	);
}

/**
 * Shops whose own name says what they are ("Uber", "MOL") but that sit in
 * Other or nowhere are filed by those words, so they never come up as a
 * question. Never a person, never one the user answered.
 */
export async function fileByWords(
	txs: PeriodTx[],
	own: ReadonlyMap<string, Own>,
	labelled: (key: string) => boolean,
): Promise<number> {
	const moves = new Map<string, string[]>();
	for (const t of txs) {
		if (t.person || t.fixed) continue;
		if (t.category !== null && t.category !== "other") continue;
		if (own.get(t.id)?.category || labelled(t.key)) continue;
		const words = categoryByWords(t.title);
		if (!words) continue;
		moves.set(words, [...(moves.get(words) ?? []), t.id]);
		t.category = words;
	}
	for (const [category, ids] of moves)
		await db
			.update(transactions)
			.set({ category })
			.where(
				and(
					inArray(transactions.id, ids),
					sql`(${transactions.category} is null or ${transactions.category} = 'other')`,
				),
			);
	return [...moves.values()].reduce((n, ids) => n + ids.length, 0);
}

const isKey = (k: string) => /^[a-z0-9]{1,80}$/.test(k);

export async function toSortFor(
	userId: string,
	from: string,
	to: string,
): Promise<ToSort> {
	const [txs, labels, own] = await Promise.all([
		loadTxs(userId, from, to),
		labelsOf(userId),
		ownAnswers(userId),
	]);
	await sortUnsorted(userId, txs);
	const labelled = (key: string) => Boolean(labels.get(`out|${key}`)?.category);
	await fileByWords(txs, own, labelled);
	const shopKeys = [...new Set(txs.filter((t) => !t.person).map((t) => t.key))];
	const [shared, earlier] = await Promise.all([
		sharedDetails(shopKeys),
		earlierAnswers(userId),
	]);
	const items: (ToSortItem & { at: number; cents: number })[] = [];
	for (const t of txs) {
		const mine = own.get(t.id);
		const answer = t.person ? undefined : shared.get(t.key);
		const why = whyToSort(t, {
			own: mine?.category ?? null,
			labelled: labelled(t.key),
			shared: answer,
		});
		if (!why) continue;
		const suggestion = suggestionFor(t, why, earlier, answer);
		items.push({
			id: t.id,
			title: t.title,
			money: { amount: Math.abs(t.amount).toFixed(2), currency: t.currency },
			date: t.date,
			time: t.time,
			category: t.category,
			why,
			person: t.person,
			suggestion,
			choices: choicesOf(t.person, suggestion?.category ?? null),
			group: mine?.group ?? null,
			logo: t.person ? null : logoOf(t.title),
			initials: initialsOf(t.title),
			key: isKey(t.key) ? t.key : null,
			at: t.occurredAt.getTime(),
			cents: Math.round(Math.abs(t.amount) * 100),
		});
	}
	items.sort((a, b) => b.at - a.at);
	const currency = items[0]?.money.currency ?? "HUF";
	const cents = items
		.filter((i) => i.money.currency === currency)
		.reduce((s, i) => s + i.cents, 0);
	return {
		items: items.map(({ at: _a, cents: _c, ...i }) => i),
		total: items.length ? { amount: (cents / 100).toFixed(2), currency } : null,
		people: items.filter((i) => i.why === "person").length,
	};
}
