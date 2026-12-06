import { eq } from "drizzle-orm";
import { db } from "../../client";
import { merchantAnswers, savingDestinations } from "../../tables/categorise";
import { checkins } from "../../tables/checkins";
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
import { scoped, seedUser as seedUserV1 } from "../v1";
import { buildPersonaV2, JAPAN_POCKET, merchantKeyOf } from "./persona";

export async function seedUserV2(userId: string, now = new Date()) {
	const base = await seedUserV1(userId, now);
	const p = buildPersonaV2(now);
	const id = (key: string) => scoped(userId, key);
	const target = (r: { transactionId?: string; moneyInId?: string }) => ({
		transactionId: r.transactionId ? id(r.transactionId) : null,
		moneyInId: r.moneyInId ? id(r.moneyInId) : null,
	});
	await db.transaction(async (tx) => {
		for (const table of [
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
	});
	return {
		...base,
		transactions: base.transactions + p.bankPurchases.length,
		moneyIn: p.moneyIn.length,
		checkins: p.checkins.length,
	};
}
