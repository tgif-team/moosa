import {
	and,
	db,
	desc,
	eq,
	inArray,
	isNull,
	merchantAnswers,
	transactions,
} from "@moosa/db";
import { CATEGORY_PRESETS } from "@moosa/shared";
import { decide } from "../decide";
import { maskPeople, readHiddenKeys } from "../money/store";
import { refreshLater } from "../moosa/refresh";
import { aiUsesPurchaseDetails } from "../settings";
import { keyOf } from "./names";
import { categoriseStored } from "./resolve";

export const SHARED_CONFIDENCE = 0.6;
export const SHARED_PER_RUN = 20;

export async function sharedAnswers(
	keys: string[],
): Promise<Map<string, string | null>> {
	if (!keys.length) return new Map();
	const rows = await db
		.select({ key: merchantAnswers.key, category: merchantAnswers.category })
		.from(merchantAnswers)
		.where(inArray(merchantAnswers.key, keys));
	return new Map(rows.map((r) => [r.key, r.category]));
}

export async function askShopCategory(
	merchantRaw: string,
	ask: typeof decide = decide,
): Promise<{ category: string | null; confidence: number }> {
	const { category } = await ask({
		state: { merchant: merchantRaw },
		questions: {
			category: {
				type: "choice",
				instructions:
					"Which spending category does this shop or payee from a Hungarian bank statement belong to?",
				criteria: Object.fromEntries(
					[...CATEGORY_PRESETS, "saved"].map((c) => [c, null]),
				),
			},
		},
		fallback: {
			category: {
				type: "choice",
				choice: "other",
				confidence: 0,
				probabilities: {},
			},
		},
	});
	return { category: category.choice, confidence: category.confidence };
}

const running = new Map<string, Promise<number>>();

export function fillShared(
	userId: string,
	deps: {
		aiOn?: (userId: string) => Promise<boolean>;
		ask?: typeof askShopCategory;
		hidden?: typeof readHiddenKeys;
	} = {},
): Promise<number> {
	const active = running.get(userId);
	if (active) return active;
	const run = fill(userId, deps).finally(() => running.delete(userId));
	running.set(userId, run);
	return run;
}

async function fill(
	userId: string,
	deps: {
		aiOn?: (userId: string) => Promise<boolean>;
		ask?: typeof askShopCategory;
		hidden?: typeof readHiddenKeys;
	},
): Promise<number> {
	const {
		aiOn = aiUsesPurchaseDetails,
		ask = askShopCategory,
		hidden = readHiddenKeys,
	} = deps;
	try {
		if (!(await aiOn(userId))) return 0;
		const hiddenNow = await hidden(userId);
		let changed = await categoriseStored(userId);
		const rows = await db
			.select({
				source: transactions.source,
				category: transactions.category,
				merchantName: transactions.merchantName,
				merchantRaw: transactions.merchantRaw,
			})
			.from(transactions)
			.where(
				and(
					eq(transactions.userId, userId),
					isNull(transactions.category),
					inArray(transactions.source, ["bank", "import"]),
				),
			)
			.orderBy(desc(transactions.occurredAt));
		const masked = maskPeople(rows, hiddenNow);
		const byKey = new Map<string, string>();
		for (const [i, row] of rows.entries()) {
			const name = row.merchantName ?? row.merchantRaw;
			if (masked[i] !== row || /\(bank transfer\)$/i.test(name)) continue;
			const key = keyOf(row);
			if (key !== "unknown" && !byKey.has(key)) byKey.set(key, row.merchantRaw);
		}
		const known = await sharedAnswers([...byKey.keys()]);
		const todo = [...byKey].filter(([key]) => !known.has(key));
		for (const [key, raw] of todo.slice(0, SHARED_PER_RUN)) {
			const { category, confidence } = await ask(raw);
			await db
				.insert(merchantAnswers)
				.values({
					key,
					category: confidence >= SHARED_CONFIDENCE ? category : null,
					confidence,
				})
				.onConflictDoNothing();
		}
		changed += await categoriseStored(userId);
		return changed;
	} catch {
		console.warn("[categorise] shared answers not filled");
		return 0;
	}
}

export function fillSharedLater(userId: string): void {
	void fillShared(userId).then((n) => {
		if (n > 0) refreshLater(userId);
	});
}
