import {
	and,
	db,
	desc,
	eq,
	inArray,
	merchantAnswers,
	transactions,
} from "@moosa/db";
import { CATEGORY_PRESETS } from "@moosa/shared";
import { decide } from "../decide";
import { maskPeople, readHiddenKeys } from "../money/store";
import { refreshLater } from "../moosa/refresh";
import { aiUsesPurchaseDetails } from "../settings";
import { brandAtWordStart } from "./brands";
import { isBusiness, keyOf, looksLikePerson } from "./names";
import { askNames } from "./naming";
import { applyNames, categoriseStored } from "./resolve";

export const SHARED_CONFIDENCE = 0.6;
export const SHARED_PER_RUN = 100;

export type SharedAnswer = {
	category: string | null;
	confidence: number;
	name: string | null;
	kind: string | null;
	person: boolean;
};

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

export async function sharedDetails(
	keys: string[],
): Promise<Map<string, SharedAnswer>> {
	if (!keys.length) return new Map();
	const rows = await db
		.select({
			key: merchantAnswers.key,
			category: merchantAnswers.category,
			confidence: merchantAnswers.confidence,
			name: merchantAnswers.name,
			kind: merchantAnswers.kind,
			person: merchantAnswers.person,
		})
		.from(merchantAnswers)
		.where(inArray(merchantAnswers.key, keys));
	return new Map(rows.map(({ key, ...answer }) => [key, answer]));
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
		names?: typeof askNames;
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
		names?: typeof askNames;
	},
): Promise<number> {
	const {
		aiOn = aiUsesPurchaseDetails,
		ask = askShopCategory,
		hidden = readHiddenKeys,
		names = askNames,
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
					inArray(transactions.source, ["bank", "import"]),
				),
			)
			.orderBy(desc(transactions.occurredAt));
		const masked = maskPeople(rows, hiddenNow);
		const byKey = new Map<string, { raw: string; open: boolean }>();
		for (const [i, row] of rows.entries()) {
			const name = row.merchantName ?? row.merchantRaw;
			if (
				masked[i] !== row ||
				/\(bank transfer\)$/i.test(name) ||
				(!isBusiness(row) && looksLikePerson(name))
			)
				continue;
			const key = keyOf(row);
			if (key === "unknown") continue;
			const seen = byKey.get(key);
			if (seen) seen.open ||= row.category === null;
			else
				byKey.set(key, { raw: row.merchantRaw, open: row.category === null });
		}
		const known = await sharedDetails([...byKey.keys()]);
		const nameTodo = [...byKey]
			.filter(([key, { raw }]) => {
				const k = known.get(key);
				return (
					!brandAtWordStart(raw) &&
					(!k || (k.name === null && k.kind === null && !k.person))
				);
			})
			.slice(0, SHARED_PER_RUN)
			.map(([key, { raw }]) => ({ key, raw }));
		const named = nameTodo.length ? await names(nameTodo) : new Map();
		const categoryTodo = [...byKey]
			.filter(([key, { open }]) => {
				const k = known.get(key);
				return (
					open &&
					!named.get(key)?.person &&
					(!k || (k.category === null && k.confidence === 0 && !k.person))
				);
			})
			.slice(0, SHARED_PER_RUN);
		const answers = new Map<
			string,
			{ category: string | null; confidence: number }
		>();
		for (const [key, { raw }] of categoryTodo) answers.set(key, await ask(raw));
		for (const key of new Set([...answers.keys(), ...named.keys()])) {
			const answer = answers.get(key);
			const shop = named.get(key);
			const gotName = Boolean(shop && (shop.name || shop.kind || shop.person));
			const gotCategory = Boolean(answer && answer.confidence > 0);
			if (!gotName && !gotCategory) continue;
			const category =
				!answer ||
				!gotCategory ||
				shop?.person ||
				(answer.category === "saved" && answer.confidence < SHARED_CONFIDENCE)
					? null
					: answer.category;
			const confidence = gotCategory && answer ? answer.confidence : 0;
			await db
				.insert(merchantAnswers)
				.values({
					key,
					category,
					confidence,
					name: shop?.name ?? null,
					kind: shop?.kind ?? null,
					person: shop?.person ?? false,
				})
				.onConflictDoUpdate({
					target: merchantAnswers.key,
					set: {
						...(gotCategory ? { category, confidence } : {}),
						...(gotName && shop
							? { name: shop.name, kind: shop.kind, person: shop.person }
							: {}),
						...(shop?.person ? { category: null } : {}),
					},
				});
		}
		changed += await categoriseStored(userId);
		changed += await applyNames(userId);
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
