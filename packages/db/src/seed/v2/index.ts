import { and, eq, gte, lt, notInArray } from "drizzle-orm";
import { db } from "../../client";
import { merchantAnswers, savingDestinations } from "../../tables/categorise";
import { checkins } from "../../tables/checkins";
import { goals } from "../../tables/goals";
import { budgets, counterpartyLabels, moneyIn } from "../../tables/money";
import {
	paymentGroups,
	paymentOrigins,
	paymentPurposes,
	paymentSplits,
} from "../../tables/payments";
import { purchaseContext } from "../../tables/purchase-context";
import { moneyQuestions } from "../../tables/questions";
import { settledCategories } from "../../tables/settled-categories";
import { teachGuesses } from "../../tables/teach";
import { transactions } from "../../tables/transactions";
import { tripMatches, trips } from "../../tables/trips";
import { scoped, seedUser as seedUserV1 } from "../v1";
import { at } from "../v1/persona";
import { buildPersonaV2, JAPAN_POCKET, merchantKeyOf } from "./persona";
import { buildTrips } from "./trips";

const dayMonth = (date: string) =>
	new Date(`${date}T12:00:00Z`).toLocaleDateString("en-GB", {
		day: "numeric",
		month: "short",
		timeZone: "UTC",
	});

export async function seedUserV2(userId: string, now = new Date()) {
	const base = await seedUserV1(userId, now);
	const p = buildPersonaV2(now);
	const t = buildTrips(now);
	const id = (key: string) => scoped(userId, key);
	const target = (r: { transactionId?: string; moneyInId?: string }) => ({
		transactionId: r.transactionId ? id(r.transactionId) : null,
		moneyInId: r.moneyInId ? id(r.moneyInId) : null,
	});
	await db.transaction(async (tx) => {
		for (const table of [
			trips,
			checkins,
			moneyIn,
			counterpartyLabels,
			budgets,
			paymentGroups,
			moneyQuestions,
			teachGuesses,
			savingDestinations,
		]) {
			await tx.delete(table).where(eq(table.userId, userId));
		}
		await tx.insert(transactions).values(
			p.bankPurchases.map((t) => ({
				...t,
				id: id(t.id),
				userId,
				currency: "HUF",
				occurredAt: new Date(t.occurredAt),
				source: "bank" as const,
			})),
		);
		await tx.insert(moneyIn).values(
			p.moneyIn.map((m) => ({
				...m,
				id: id(m.id),
				userId,
				refHash: `seed-${m.id}`,
				currency: "HUF",
				occurredAt: new Date(m.occurredAt),
			})),
		);
		await tx
			.insert(counterpartyLabels)
			.values(p.labels.map((l) => ({ ...l, userId })));
		await tx
			.insert(paymentGroups)
			.values({ id: id(p.group.id), userId, name: p.group.name });
		await tx.insert(paymentPurposes).values(
			p.purposes.map(({ grouped, ...r }) => ({
				...r,
				...target(r),
				id: id(r.id),
				userId,
				groupId: grouped ? id(p.group.id) : null,
			})),
		);
		await tx.insert(paymentOrigins).values(
			p.origins.map((r) => ({
				...r,
				...target(r),
				id: id(r.id),
				userId,
			})),
		);
		if (p.splits.length)
			await tx.insert(paymentSplits).values(
				p.splits.map((s) => ({
					...s,
					...target(s),
					transactionId: id(s.transactionId),
					id: id(s.id),
					userId,
					currency: "HUF",
				})),
			);
		await tx.insert(settledCategories).values(
			p.settled.map((s) => ({
				...s,
				transactionId: id(s.transactionId),
				userId,
			})),
		);
		if (p.contexts.length)
			await tx.insert(purchaseContext).values(
				p.contexts.map((c) => ({
					...c,
					transactionId: id(c.transactionId),
					userId,
					late: true,
					scoredKind: null,
					source: "later" as const,
					decidedBy: "user" as const,
				})),
			);
		await tx.insert(checkins).values(p.checkins.map((c) => ({ ...c, userId })));
		await tx.insert(budgets).values({ ...p.budget, userId });
		// #240: the Japan pocket's transfers count toward the Japan goal.
		await tx.insert(savingDestinations).values({
			userId,
			key: merchantKeyOf(JAPAN_POCKET),
			goalId: id("goal-japan"),
		});
		await tx.insert(moneyQuestions).values(
			p.questions.map((q) => ({
				...q,
				userId,
				status: "open" as const,
			})),
		);
		await tx
			.insert(merchantAnswers)
			.values(p.merchantAnswers)
			.onConflictDoNothing();
		// #269: the ski weekend's bucket is a saving goal, started 12 days ago.
		const skiWords = `${t.ski.title}, ${dayMonth(t.ski.from)} – ${dayMonth(t.ski.to)}`;
		await tx.insert(goals).values({
			id: id(t.ski.goalId),
			userId,
			type: "save_toward",
			originalWords: skiWords,
			details: {
				target: {
					amount: String(t.ski.lines.reduce((s, l) => s + l.amount, 0)),
					currency: "HUF",
				},
				by: t.ski.from,
			},
			createdAt: new Date(now.getTime() - t.ski.goalBack * 86_400_000),
		});
		// The ski weekend's payment group (#234), so payments can be put in it.
		await tx
			.insert(paymentGroups)
			.values({ id: id("v2-group-ski"), userId, name: t.ski.title });
		await tx.insert(trips).values([
			{
				id: id(t.ski.id),
				userId,
				title: t.ski.title,
				kind: t.ski.kind,
				from: t.ski.from,
				to: t.ski.to,
				lines: t.ski.lines,
				goalId: id(t.ski.goalId),
				groupId: id("v2-group-ski"),
				asides: t.ski.asides,
				createdAt: new Date(now.getTime() - t.ski.goalBack * 86_400_000),
			},
			{
				id: id(t.balaton.id),
				userId,
				title: t.balaton.title,
				kind: t.balaton.kind,
				from: t.balaton.from,
				to: t.balaton.to,
				lines: t.balaton.lines,
				groupId: id(p.group.id),
			},
		]);
		await tx.insert(transactions).values(
			t.purchases.map((x) => ({
				...x,
				id: id(x.id),
				userId,
				currency: "HUF",
				occurredAt: new Date(x.occurredAt),
				source: "bank" as const,
			})),
		);
		// Her everyday Budapest purchases on those two days weren't the trip.
		const ownIds = t.purchases.map((x) => id(x.id));
		const sameDays = await tx
			.select({ id: transactions.id })
			.from(transactions)
			.where(
				and(
					eq(transactions.userId, userId),
					gte(transactions.occurredAt, new Date(at(t.balaton.from, "00:00"))),
					lt(transactions.occurredAt, new Date(at(t.balaton.to, "23:59"))),
					notInArray(transactions.id, ownIds),
				),
			);
		await tx.insert(tripMatches).values([
			...t.alsoIn.map((x) => ({
				tripId: id(t.balaton.id),
				userId,
				transactionId: id(x),
				answer: "in" as const,
			})),
			...sameDays.map((r) => ({
				tripId: id(t.balaton.id),
				userId,
				transactionId: r.id,
				answer: "out" as const,
			})),
		]);
	});
	return {
		...base,
		transactions: base.transactions + p.bankPurchases.length,
		moneyIn: p.moneyIn.length,
		checkins: p.checkins.length,
	};
}
