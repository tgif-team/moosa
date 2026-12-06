import type { Money, PaymentDetail, SplitOffer } from "@moosa/shared";
import { formatDate, formatMoney, localDate } from "./display";
import { weekdayName } from "./week";

type Purpose = {
	category: string | null;
	note: string | null;
	group: string | null;
};

const weekdayOf = (iso: string) => weekdayName(localDate(new Date(iso)));

export function offerLines(o: SplitOffer): {
	title: string;
	line: string;
	hint: string | null;
	button: string;
} {
	return {
		title: `${o.purchase.name} · ${weekdayOf(o.purchase.occurredAt)}`,
		line: `${formatMoney(o.purchase.paid)}, and ${o.back.from} sent you ${formatMoney(o.back.amount)} on ${weekdayOf(o.back.occurredAt)}.`,
		hint: o.learned ? "Like last time." : null,
		button: `Count my ${o.part === "half" ? "half" : "part"}: ${formatMoney(o.yours)}`,
	};
}

export function purposeChanges(
	before: Purpose,
	form: { category: string | null; note: string; group: string },
): Partial<Purpose> {
	const after: Purpose = {
		category: form.category,
		note: form.note.trim() || null,
		group: form.group.trim() || null,
	};
	const changes: Partial<Purpose> = {};
	for (const k of ["category", "note", "group"] as const)
		if (after[k] !== before[k]) changes[k] = after[k];
	return changes;
}

export function sharedLines(
	split: NonNullable<PaymentDetail["split"]>,
	yours: Money,
): { head: string; rows: string[] } {
	return {
		head: `Your part: ${formatMoney(yours)} of ${formatMoney(split.paid)}`,
		rows: split.others.map(({ amount, from, at }) =>
			from === null && at === null
				? `${formatMoney(amount)} was someone else's part`
				: `${from ?? "Someone"} paid back ${formatMoney(amount)}${at ? ` on ${formatDate(localDate(new Date(at)))}` : ""}`,
		),
	};
}
