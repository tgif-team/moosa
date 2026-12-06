import {
	and,
	counterpartyLabels,
	db,
	eq,
	goalMatchDecisions,
	moneyIn,
	paymentGroups,
	paymentOrigins,
	paymentPurposes,
	sql,
	transactionFlags,
	transactions,
} from "@moosa/db";
import {
	GROUP_NAME_MAX,
	IN_CATEGORIES,
	OUT_CATEGORIES,
	type PaymentSide,
	PURPOSE_NOTE_MAX,
} from "@moosa/shared";
import { keyOf } from "../categorise/names";
import { FIXED_CATEGORIES } from "../import/normalise";
import { restoreOrigins, saveOrigins } from "./origins";

export type PurposeInput = {
	category?: string | null;
	note?: string | null;
	group?: string | null;
	noSplit?: boolean;
};

export type PurposeState = {
	category: string | null;
	note: string | null;
	group: string | null;
	noSplit: boolean;
};

const purposeTarget = (side: PaymentSide) =>
	side === "out" ? paymentPurposes.transactionId : paymentPurposes.moneyInId;

export async function purposeOf(
	userId: string,
	side: PaymentSide,
	id: string,
): Promise<PurposeState | null> {
	const [row] = await db
		.select({
			category: paymentPurposes.category,
			note: paymentPurposes.note,
			group: paymentGroups.name,
			noSplit: paymentPurposes.noSplit,
		})
		.from(paymentPurposes)
		.leftJoin(paymentGroups, eq(paymentGroups.id, paymentPurposes.groupId))
		.where(
			and(eq(paymentPurposes.userId, userId), eq(purposeTarget(side), id)),
		);
	return row ?? null;
}

async function paymentOf(userId: string, side: PaymentSide, id: string) {
	if (side === "out") {
		const [row] = await db
			.select({
				category: transactions.category,
				merchantName: transactions.merchantName,
				merchantRaw: transactions.merchantRaw,
				fixedCost: transactionFlags.fixedCost,
			})
			.from(transactions)
			.leftJoin(
				transactionFlags,
				eq(transactionFlags.transactionId, transactions.id),
			)
			.where(and(eq(transactions.id, id), eq(transactions.userId, userId)));
		return row && { ...row, key: keyOf(row) };
	}
	const [row] = await db
		.select({ category: moneyIn.category, key: moneyIn.payerKey })
		.from(moneyIn)
		.where(and(eq(moneyIn.id, id), eq(moneyIn.userId, userId)));
	return row && { ...row, fixedCost: null };
}

async function groupIdOf(userId: string, name: string): Promise<string> {
	const find = () =>
		db
			.select({ id: paymentGroups.id })
			.from(paymentGroups)
			.where(
				and(
					eq(paymentGroups.userId, userId),
					sql`lower(${paymentGroups.name}) = lower(${name})`,
				),
			);
	const [found] = await find();
	if (found) return found.id;
	await db.insert(paymentGroups).values({ userId, name }).onConflictDoNothing();
	const [made] = await find();
	return made.id;
}

const setFixedCost = (transactionId: string, fixedCost: boolean) =>
	db
		.update(transactionFlags)
		.set({ fixedCost })
		.where(eq(transactionFlags.transactionId, transactionId));

export async function setPurpose(
	userId: string,
	side: PaymentSide,
	id: string,
	input: PurposeInput,
): Promise<
	| { ok: true; before: PurposeState | null; after: PurposeState | null }
	| { ok: false; reason: "not_found" | "bad_category" | "bad_group" }
> {
	const out = side === "out";
	if (
		input.category != null &&
		!(out ? OUT_CATEGORIES : IN_CATEGORIES).includes(input.category)
	)
		return { ok: false, reason: "bad_category" };
	const groupName = input.group?.trim();
	if (input.group != null && (!groupName || groupName.length > GROUP_NAME_MAX))
		return { ok: false, reason: "bad_group" };
	const payment = await paymentOf(userId, side, id);
	if (!payment) return { ok: false, reason: "not_found" };
	const before = await purposeOf(userId, side, id);
	const groupId =
		input.group === undefined
			? undefined
			: groupName
				? await groupIdOf(userId, groupName)
				: null;
	const next: PurposeState = {
		category:
			input.category === undefined
				? (before?.category ?? null)
				: input.category,
		note:
			input.note === undefined
				? (before?.note ?? null)
				: input.note?.trim().slice(0, PURPOSE_NOTE_MAX) || null,
		group:
			input.group === undefined ? (before?.group ?? null) : (groupName ?? null),
		noSplit: input.noSplit ?? before?.noSplit ?? false,
	};
	const was = before?.category ?? null;
	const writeCategory = (category: string | null) =>
		out
			? db.update(transactions).set({ category }).where(eq(transactions.id, id))
			: db.update(moneyIn).set({ category }).where(eq(moneyIn.id, id));

	const label = await db.query.counterpartyLabels.findFirst({
		where: and(
			eq(counterpartyLabels.userId, userId),
			eq(counterpartyLabels.key, payment.key),
			eq(counterpartyLabels.direction, side),
		),
	});

	if (was === null && next.category !== null)
		await saveOrigins(userId, side, [
			{
				id,
				category:
					label?.category && payment.category === label.category
						? null
						: payment.category,
				fixedCost: payment.fixedCost,
			},
		]);
	if (next.category !== null && next.category !== was) {
		await writeCategory(next.category);
		if (out && !FIXED_CATEGORIES.has(next.category))
			await setFixedCost(id, false);
	}
	if (was !== null && next.category === null) {
		if (label?.category) {
			if (out) {
				const [origin] = await db
					.select({ fixedCost: paymentOrigins.fixedCost })
					.from(paymentOrigins)
					.where(eq(paymentOrigins.transactionId, id));
				if (origin?.fixedCost != null) await setFixedCost(id, origin.fixedCost);
			}
			await writeCategory(label.category);
		} else await restoreOrigins(userId, side, [id]);
	}
	if (out && next.category !== was)
		await db
			.delete(goalMatchDecisions)
			.where(eq(goalMatchDecisions.transactionId, id));

	const target = purposeTarget(side);
	if (
		next.category === null &&
		next.note === null &&
		next.group === null &&
		!next.noSplit
	) {
		await db
			.delete(paymentPurposes)
			.where(and(eq(paymentPurposes.userId, userId), eq(target, id)));
		return { ok: true, before, after: null };
	}
	const values = {
		category: next.category,
		note: next.note,
		groupId,
		noSplit: next.noSplit,
		updatedAt: new Date(),
	};
	await db
		.insert(paymentPurposes)
		.values({
			userId,
			...(out ? { transactionId: id } : { moneyInId: id }),
			...values,
		})
		.onConflictDoUpdate({ target, set: values });
	return { ok: true, before, after: await purposeOf(userId, side, id) };
}

export async function ownNotes(userId: string): Promise<Map<string, string>> {
	const rows = await db
		.select({ id: paymentPurposes.transactionId, note: paymentPurposes.note })
		.from(paymentPurposes)
		.where(eq(paymentPurposes.userId, userId));
	const notes = new Map<string, string>();
	for (const r of rows) if (r.id && r.note) notes.set(r.id, r.note);
	return notes;
}
