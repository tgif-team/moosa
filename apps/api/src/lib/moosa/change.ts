import { db, moneyIn, sql, transactions } from "@moosa/db";
import {
	CATEGORY_LABELS,
	CHECKIN_FEEL_LABELS,
	type CHECKIN_FEELS,
	CHECKIN_TAG_LABELS,
	type CHECKIN_TAGS,
	categoryLabel,
	categoryWords,
	dateSchema,
	GROUP_NAME_MAX,
	IN_CATEGORIES,
	incomeLabel,
	MOOSA_PROPOSAL_TTL_MS,
	MOOSA_SENDER_ID,
	type MoosaCard,
	OUT_CATEGORIES,
	parseMoosaCard,
} from "@moosa/shared";
import { isBusiness, keyOf, looksLikePerson } from "../categorise/names";
import { localDay } from "../import/values";
import { formatMoney } from "../money";
import { groupsFor } from "../money/payment-reads";
import { offersFor } from "../money/splits";
import { allPurchases } from "../money/store";
import { todayIn } from "../review/dates";
import { numbersIn } from "../review/insight";
import { addDays, daysBetween } from "../score/util";
import {
	type Acted,
	has,
	purchaseNamed,
	WHICH_MONEY_IN,
	whichPurchase,
} from "./act";
import { shopLike, shopRow, stampOf, stateOf } from "./actions";
import {
	type AskDeps,
	type AskPack,
	type AskRefs,
	fetchThread,
	type HistoryTurn,
	shortAmounts,
} from "./ask";
import { LOOKUP_BACK_DAYS } from "./lookup";
import {
	dayLabel,
	loadPurchases,
	loadPurchasesByIds,
	nameOf,
	type PackPurchase,
	type PurchaseRow,
	packPurchase,
	purchaseTitle,
} from "./purchases";

export const CHANGE_WHAT = "Tell me which payment, and what it was.";
export const CHANGE_SAME = "That one is already saved like that.";
export const MONEY_IN_NONE =
	"I can't find that money in. How much was it, and when?";
export const NOTHING_TO_UNDO = "There's nothing I can undo right now.";
export const LABEL_NOT_PERSON = "That payment went to a shop, not a person.";
export const REMOVE_CASH_ONLY =
	"I can only remove a cash purchase you added yourself. That one came from your bank, so it stays. I can change its category instead.";

export type ChangeReply = {
	changes: {
		what:
			| "payment"
			| "everything_at"
			| "split"
			| "money_in"
			| "add"
			| "remove"
			| "checkin"
			| "budget"
			| "group_rename"
			| "undo";
		ref: string | null;
		category: string | null;
		group: string | null;
		mine: "half" | "third" | "quarter" | null;
		amount: string | null;
		date: string | null;
		merchant: string | null;
		feel: (typeof CHECKIN_FEELS)[number] | null;
		tags: (typeof CHECKIN_TAGS)[number][] | null;
	}[];
	followUp: string | null;
};
export type Change =
	| ChangeReply["changes"][number]
	| { what: "label"; ref: string | null; words: string };

export type Candidate = PackPurchase & {
	ref: string;
	named?: true;
	viewing?: true;
};

export type ChangeDeps = {
	purchases: typeof loadPurchases;
	purchasesByIds: typeof loadPurchasesByIds;
	realNames: (
		userId: string,
		from: string,
		to: string,
	) => Promise<Map<string, string>>;
	moneyIn: (
		userId: string,
		since: Date,
	) => Promise<
		{
			id: string;
			amount: string;
			currency: string;
			occurredAt: Date;
			payerName: string | null;
		}[]
	>;
	keyCount: (
		userId: string,
		transactionId: string,
		category: string,
	) => Promise<number>;
	offers: typeof offersFor;
	groups: typeof groupsFor;
	thread: AskDeps["thread"];
	state: typeof stateOf;
	shopLike: (userId: string, transactionId: string) => Promise<boolean>;
};

export async function realNames(userId: string, from: string, to: string) {
	const rows = await db
		.select({
			id: transactions.id,
			merchantName: transactions.merchantName,
			merchantRaw: transactions.merchantRaw,
		})
		.from(transactions)
		.where(
			sql`${transactions.userId} = ${userId} and ${transactions.occurredAt} >= ${new Date(`${addDays(from, -1)}T00:00:00Z`)} and ${transactions.occurredAt} < ${new Date(`${addDays(to, 2)}T00:00:00Z`)}`,
		);
	return new Map(rows.map((r) => [r.id, r.merchantName ?? r.merchantRaw]));
}

async function moneyInSince(userId: string, since: Date) {
	return db
		.select({
			id: moneyIn.id,
			amount: moneyIn.amount,
			currency: moneyIn.currency,
			occurredAt: moneyIn.occurredAt,
			payerName: moneyIn.payerName,
		})
		.from(moneyIn)
		.where(
			sql`${moneyIn.userId} = ${userId} and ${moneyIn.occurredAt} >= ${since}`,
		);
}

async function keyCount(
	userId: string,
	transactionId: string,
	category: string,
) {
	const all = await allPurchases(userId);
	const self = all.find((r) => r.id === transactionId);
	if (!self) return 0;
	const key = keyOf(self);
	return all.filter((r) => keyOf(r) === key && r.category !== category).length;
}

const defaults: ChangeDeps = {
	purchases: loadPurchases,
	purchasesByIds: loadPurchasesByIds,
	realNames,
	moneyIn: moneyInSince,
	keyCount,
	offers: offersFor,
	groups: groupsFor,
	thread: fetchThread,
	state: stateOf,
	shopLike,
};

const FRIEND = "a friend";
const OLDER_MAX = 20;
const DAY_MS = 86_400_000;
const PARTS = { half: 2, third: 3, quarter: 4 } as const;
const CATEGORY_KEYS = [
	...new Set([...OUT_CATEGORIES, ...Object.keys(CATEGORY_LABELS)]),
];

const personLike = (r: { merchantName: string | null; merchantRaw: string }) =>
	looksLikePerson(r.merchantName ?? r.merchantRaw) && !isBusiness(r);

function friendly(row: PurchaseRow): PurchaseRow {
	const { source } = row as PurchaseRow & { source?: string };
	return source !== "bank" &&
		source !== "import" &&
		!shopRow({ ...row, source })
		? { ...row, merchantName: FRIEND, merchantRaw: FRIEND }
		: row;
}

const fold = (s: string) =>
	s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const wordsOf = (s: string) => fold(s).match(/\p{L}+/gu) ?? [];
const whole = (n: string) => String(Math.round(Number(n)));

function heardIn(question: string) {
	const amounts = new Set(numbersIn(question).map(whole));
	const words = new Set(wordsOf(question));
	const lower = new Set(
		(question.match(/\p{L}+/gu) ?? [])
			.filter((w) => !/^\p{Lu}/u.test(w))
			.map(fold),
	);
	return {
		typedLower: (name: string) => wordsOf(name).some((w) => lower.has(w)),
		amount: (p: { amount: string; paid?: string }) =>
			[p.amount, p.paid].some((a) => a !== undefined && amounts.has(whole(a))),
		person: (name: string | null | undefined) =>
			!!name &&
			looksLikePerson(name) &&
			wordsOf(name).some((w) => w.length >= 3 && words.has(w)),
		word: (text: string) => wordsOf(text).some((w) => words.has(w)),
	};
}

export async function candidatesFor(
	userId: string,
	question: string,
	pack: AskPack,
	refs: AskRefs,
	at: Date,
	deps: Partial<ChangeDeps> = {},
): Promise<{
	purchases: Candidate[];
	refs: AskRefs;
	groups: { ref: string; id: string; name: string }[];
}> {
	const d = { ...defaults, ...deps };
	const today = todayIn(at);
	const from = addDays(today, -LOOKUP_BACK_DAYS);
	const [rows, real, groups] = await Promise.all([
		d.purchases(userId, from, today).catch(() => {
			console.warn("[moosa] change purchases not read");
			return [] as PurchaseRow[];
		}),
		d.realNames(userId, from, today).catch(() => new Map<string, string>()),
		d.groups(userId).catch(() => []),
	]);
	const heard = heardIn(question);
	const named = (row: PurchaseRow) => {
		if (heard.amount(row)) return true;
		const name = real.get(row.id);
		const shop = nameOf(row);
		if (
			shop &&
			(name === undefined || name === (row.merchantName ?? row.merchantRaw)) &&
			has(question, shop)
		)
			return true;
		return heard.person(name);
	};
	const byId = new Map(rows.map((r) => [r.id, friendly(r)]));
	const purchases = new Map(refs.purchases);
	const recentIds = new Set<string>();
	const recent = pack.recent.flatMap((p): Candidate[] => {
		const entry = p.ref ? refs.purchases.get(p.ref) : undefined;
		if (!p.ref || !entry) return [];
		recentIds.add(entry.id);
		const row = byId.get(entry.id);
		if (row)
			purchases.set(p.ref, { ...entry, title: purchaseTitle(row, today) });
		return [
			{
				...p,
				ref: p.ref,
				...(row && { merchant: nameOf(row) }),
				...(row && named(row) && { named: true as const }),
				...(pack.viewing?.purchase === p.ref && { viewing: true as const }),
			},
		];
	});
	const older = [...byId.values()]
		.filter((r) => !recentIds.has(r.id) && named(r))
		.sort((a, b) => b.occurredAt.getTime() - a.occurredAt.getTime())
		.slice(0, OLDER_MAX)
		.map((row, i): Candidate => {
			const ref = `c${i + 1}`;
			purchases.set(ref, { id: row.id, title: purchaseTitle(row, today) });
			return { ref, ...packPurchase(row, today), named: true };
		});
	return {
		purchases: [...recent, ...older],
		refs: { ...refs, purchases },
		groups: groups.map((g, i) => ({
			ref: `t${i + 1}`,
			id: g.id,
			name: g.name,
		})),
	};
}

type Line = { line: string; reason: "clarify" | "answered"; picker?: true };

type ChangeCtx = {
	userId: string;
	question: string;
	history: HistoryTurn[];
	pack: AskPack;
	refs: AskRefs;
	at: Date;
};

type Found = Awaited<ReturnType<typeof candidatesFor>>;

const shortDay = new Intl.DateTimeFormat("en-GB", {
	timeZone: "UTC",
	day: "numeric",
	month: "short",
});

const orList = (items: string[]) =>
	items.length > 1
		? `${items.slice(0, -1).join(", ")} or ${items.at(-1)}`
		: (items[0] ?? "");

const isDay = (s: string) => dateSchema.safeParse(s).success;

export async function cardsForChanges(
	ctx: ChangeCtx,
	changes: Change[],
	deps: Partial<ChangeDeps> = {},
): Promise<Acted> {
	const d = { ...defaults, ...deps };
	const found = await candidatesFor(
		ctx.userId,
		ctx.question,
		ctx.pack,
		ctx.refs,
		ctx.at,
		d,
	);
	return (
		(await grounded(ctx, found, changes, d)) ?? {
			line: CHANGE_WHAT,
			reason: "clarify",
		}
	);
}

async function grounded(
	ctx: ChangeCtx,
	found: Found,
	changes: Change[],
	d: ChangeDeps,
): Promise<{ cards: MoosaCard[] } | Line | null> {
	const { userId, question, history, pack, at } = ctx;
	const today = todayIn(at);
	const heard = heardIn(question);
	const numbers = [...numbersIn(question), ...shortAmounts(question)];
	const stated = (s: string | null) => {
		const n = s === null ? undefined : numbersIn(s)[0];
		return n !== undefined && numbers.includes(n) ? Number(n) : null;
	};
	const since = new Date(at.getTime() - LOOKUP_BACK_DAYS * DAY_MS);
	const currency = pack.now.spentToday?.currency ?? "HUF";
	const on = (date: string) => {
		const label = dayLabel(date, today);
		return label === "today" || label === "yesterday" ? label : `on ${label}`;
	};
	const points = (p: Candidate) =>
		purchaseNamed(p, pack.recent, question, history);
	const which: Line = { line: whichPurchase(pack.recent), reason: "clarify" };
	const fromRefs = async (
		ref: string,
		id: string,
	): Promise<Candidate | undefined> => {
		const [row] = await d.purchasesByIds(userId, [id]).catch(() => []);
		return row && { ref, ...packPurchase(friendly(row), today) };
	};
	const pick = async (ref: string | null, byShop = false) => {
		const entry = ref ? found.refs.purchases.get(ref) : undefined;
		if (!ref || !entry) return null;
		const c =
			found.purchases.find((p) => p.ref === ref) ??
			(await fromRefs(ref, entry.id));
		if (
			!c ||
			!(
				c.viewing ||
				entry.named ||
				points(byShop ? { ...c, category: null } : c)
			)
		)
			return null;
		const twin =
			!c.viewing &&
			!heard.amount(c) &&
			found.purchases.some(
				(o) =>
					found.refs.purchases.get(o.ref)?.id !== entry.id &&
					o.merchant === c.merchant &&
					o.day === c.day &&
					points(o),
			);
		return twin ? null : { c, id: entry.id, title: entry.title };
	};
	const sells = (p: Candidate, shop: string) => {
		const m = p.merchant ? fold(p.merchant) : "";
		return m.length >= 3 && (m.includes(shop) || shop.includes(m));
	};
	const hitFor = async (
		change: { ref: string | null; merchant: string | null },
		byShop = false,
	) => {
		const shop = fold(change.merchant ?? "").trim();
		const hit = await pick(change.ref, byShop);
		if (!shop || (hit && sells(hit.c, shop))) return hit;
		const there = found.purchases.find((p) => sells(p, shop));
		return there ? pick(there.ref, byShop) : hit;
	};
	const groupOf = (name: string | null) => {
		const g = name?.trim();
		if (!g) return null;
		const known = found.groups.find(
			(x) => x.ref === g || x.name.toLowerCase() === g.toLowerCase(),
		);
		if (known) return known.name;
		return g.length <= GROUP_NAME_MAX &&
			question.toLowerCase().includes(g.toLowerCase())
			? g
			: undefined;
	};

	const cardFor = async (change: Change): Promise<MoosaCard | Line | null> => {
		switch (change.what) {
			case "payment": {
				const hit = await hitFor(change);
				if (!hit) return which;
				const { category } = change;
				const group = groupOf(change.group);
				if (category !== null && !OUT_CATEGORIES.includes(category))
					return null;
				if (group === undefined || (category === null && group === null))
					return null;
				const words = hit.c.category;
				const old =
					words === null
						? null
						: (CATEGORY_KEYS.find((k) => categoryWords(k) === words) ?? words);
				const now = group
					? ((await d.state(userId, {
							type: "payment_set",
							side: "out",
							id: hit.id,
						})) as { group?: string | null } | null)
					: null;
				if (
					(category === null || category === old) &&
					(group === null || now?.group?.toLowerCase() === group.toLowerCase())
				)
					return { line: CHANGE_SAME, reason: "answered" };
				return {
					body: "Save this?",
					title: hit.title,
					detail: [
						category === "saved"
							? "Saved / invested: left out of spending and your score"
							: category &&
								`${old ? categoryLabel(old) : "No category"} → ${categoryLabel(category)}`,
						group && `Filed under ${group}`,
					]
						.filter((s): s is string => !!s)
						.join(". "),
					confirm:
						category === "saved"
							? "Mark it"
							: category
								? "Change it"
								: "Save it",
					action: {
						type: "payment_set",
						side: "out",
						id: hit.id,
						...(category && { category }),
						...(group && { group }),
						note: question.slice(0, 280),
					},
				};
			}
			case "everything_at": {
				const hit = await hitFor(change, true);
				if (!hit) return which;
				const { category } = change;
				if (!category || !OUT_CATEGORIES.includes(category)) return null;
				const [n, shop] = await Promise.all([
					d.keyCount(userId, hit.id, category),
					d.shopLike(userId, hit.id),
				]);
				return {
					body: "Apply this to all of them?",
					title: shop
						? `Everything at ${hit.c.merchant ?? "this shop"}`
						: "Every payment to this person",
					detail: `${n} past ${n === 1 ? "purchase becomes" : "purchases become"} ${categoryLabel(category)}, and new ones too.`,
					confirm: "Apply",
					action: {
						type: "rule_set",
						like: { side: "out", id: hit.id },
						category,
						note: null,
					},
				};
			}
			case "split": {
				const hit = await pick(change.ref);
				if (!hit) return which;
				const paid = Number(hit.c.paid ?? hit.c.amount);
				const [offer] = await d.offers(userId, at, { transactionId: hit.id });
				const back =
					offer &&
					(await d.moneyIn(userId, since)).find(
						(m) => m.id === offer.moneyInId,
					);
				if (offer && back)
					return {
						body: "Count only your part?",
						title: hit.title,
						detail: `Counts as ${formatMoney(Number(offer.yours), offer.currency)}. ${formatMoney(Number(back.amount), back.currency)} from a friend ${on(localDay(back.occurredAt))} is paid back, not income.`,
						confirm: offer.part === "half" ? "Count my half" : "Count my part",
						action: {
							type: "split",
							transactionId: hit.id,
							moneyInId: offer.moneyInId,
							amount: null,
						},
					};
				const others =
					stated(change.amount) ??
					(change.mine ? paid * (1 - 1 / PARTS[change.mine]) : null);
				if (others === null || others <= 0 || others >= paid) return null;
				const amount = others.toFixed(2);
				return {
					body: "Count only your part?",
					title: hit.title,
					detail: `Counts as ${formatMoney(paid - Number(amount), hit.c.currency)}. The rest was someone else's part.`,
					confirm: change.mine === "half" ? "Count my half" : "Count my part",
					action: {
						type: "split",
						transactionId: hit.id,
						moneyInId: null,
						amount,
					},
				};
			}
			case "money_in": {
				const { category } = change;
				if (!category || !IN_CATEGORIES.includes(category)) return null;
				const day = change.date && isDay(change.date) ? change.date : null;
				const rows = (await d.moneyIn(userId, since))
					.filter(
						(m) =>
							(heard.amount(m) || heard.person(m.payerName)) &&
							(!day || localDay(m.occurredAt) === day),
					)
					.sort((a, b) => b.occurredAt.getTime() - a.occurredAt.getTime());
				const [one] = rows;
				if (!one) return { line: MONEY_IN_NONE, reason: "clarify" };
				if (rows.length > 1)
					return {
						line: `${WHICH_MONEY_IN} ${orList(
							rows
								.slice(0, 3)
								.map(
									(m) =>
										`${formatMoney(Number(m.amount), m.currency)} on ${shortDay.format(new Date(`${localDay(m.occurredAt)}T12:00:00Z`))}`,
								),
						)}?`,
						reason: "clarify",
						picker: true,
					};
				return {
					body: "Save this?",
					title: "Money in",
					detail: `${formatMoney(Number(one.amount), one.currency)} ${on(localDay(one.occurredAt))}: ${incomeLabel(category)}`,
					confirm: "Save it",
					action: { type: "payment_set", side: "in", id: one.id, category },
				};
			}
			case "add": {
				const amount = stated(change.amount);
				const merchant = change.merchant?.trim().slice(0, 60);
				const date = change.date ?? today;
				if (
					!amount ||
					amount <= 0 ||
					!merchant ||
					!heard.word(merchant) ||
					!isDay(date) ||
					date > today ||
					daysBetween(date, today) > LOOKUP_BACK_DAYS
				)
					return null;
				const said = change.category;
				const category =
					said &&
					OUT_CATEGORIES.includes(said) &&
					[categoryWords(said), said.replace(/_/g, " ")].some((w) =>
						has(question, w),
					)
						? said
						: null;
				const name =
					personLike({ merchantName: merchant, merchantRaw: merchant }) &&
					!heard.typedLower(merchant)
						? FRIEND
						: merchant;
				return {
					body: "Add this?",
					title: `${name} · ${formatMoney(amount, currency)} · ${dayLabel(date, today)}`,
					detail: `A cash purchase${category ? `, ${categoryLabel(category)}` : ""}`,
					confirm: "Add it",
					action: {
						type: "purchase_add",
						amount: { amount: amount.toFixed(2), currency },
						merchant: name,
						category,
						date,
					},
				};
			}
			case "remove": {
				const hit = await hitFor(change);
				if (!hit) return which;
				const [row] = await d.purchasesByIds(userId, [hit.id]).catch(() => []);
				if ((row as { source?: string } | undefined)?.source !== "manual")
					return { line: REMOVE_CASH_ONLY, reason: "answered" };
				return {
					body: "Remove this purchase?",
					title: hit.title,
					detail: "A cash purchase you added",
					confirm: "Remove it",
					action: { type: "purchase_remove", transactionId: hit.id },
				};
			}
			case "checkin": {
				const date = change.date ?? addDays(today, -1);
				if (!change.feel || !isDay(date) || date > today) return null;
				const tags = [...new Set(change.tags ?? [])].slice(0, 3);
				return {
					body: "Save this?",
					title: `Check-in · ${dayLabel(date, today)}`,
					detail: [
						CHECKIN_FEEL_LABELS[change.feel],
						...tags.map((t) => CHECKIN_TAG_LABELS[t]),
					].join(" · "),
					confirm: "Save it",
					action: { type: "checkin_set", date, feel: change.feel, tags },
				};
			}
			case "budget": {
				const amount = stated(change.amount);
				if (!amount || !Number.isInteger(amount) || amount <= 0) return null;
				return {
					body: "Set this?",
					title: "Your monthly budget",
					detail: formatMoney(amount, currency),
					confirm: "Set it",
					action: { type: "budget_set", amount, currency },
				};
			}
			case "group_rename": {
				const group = found.groups.find(
					(g) =>
						g.ref === change.ref ||
						g.name.toLowerCase() === change.ref?.trim().toLowerCase(),
				);
				const name = change.group?.trim();
				if (
					!group ||
					!name ||
					name.length > GROUP_NAME_MAX ||
					!question.toLowerCase().includes(name.toLowerCase())
				)
					return null;
				return {
					body: "Rename it?",
					title: group.name,
					detail: `Renamed to ${name}`,
					confirm: "Rename it",
					action: { type: "group_set", groupId: group.id, name },
				};
			}
			case "label": {
				const hit = await pick(change.ref);
				if (!hit) return which;
				if (!heard.word(change.words)) return null;
				if (await d.shopLike(userId, hit.id))
					return { line: LABEL_NOT_PERSON, reason: "clarify" };
				const note = question.slice(0, 280);
				const was = (await d.state(userId, {
					type: "rule_set",
					like: { side: "out", id: hit.id },
					category: "",
					note,
				})) as { category?: string | null; goalId?: string | null } | null;
				return {
					body: "Remember this?",
					title: "Every payment to this person",
					detail: note,
					confirm: "Remember it",
					action: {
						type: "rule_set",
						like: { side: "out", id: hit.id },
						category: was?.category ?? "",
						note,
						...(was?.goalId && { goalId: was.goalId }),
					},
				};
			}
			case "undo": {
				const thread = (await d.thread(userId))
					.filter((m) => m.senderId === MOOSA_SENDER_ID)
					.map((m) => ({ m, card: parseMoosaCard(m.content) }))
					.sort((a, b) => b.m.seq - a.m.seq);
				const undone = new Set(
					thread.flatMap(({ card }) =>
						card?.type === "result" && card.undid !== undefined
							? [card.undid]
							: [],
					),
				);
				for (const { m, card } of thread) {
					if (
						card?.type !== "result" ||
						!card.ok ||
						!card.undo ||
						undone.has(m.seq) ||
						at.getTime() - Date.parse(m.time) > MOOSA_PROPOSAL_TTL_MS
					)
						continue;
					if (stampOf(await d.state(userId, card.undo)) !== card.stamp)
						continue;
					return {
						body: "Undo this?",
						title: card.body.slice(0, 300),
						detail: null,
						confirm: "Undo",
						action: card.undo,
						undoes: m.seq,
					};
				}
				return { line: NOTHING_TO_UNDO, reason: "answered" };
			}
		}
	};

	const cards: MoosaCard[] = [];
	let line: Line | null = null;
	for (const change of changes) {
		const made = await cardFor(change);
		if (made && "line" in made) line ??= made;
		else if (made) cards.push(made);
	}
	if (cards.length > 0) return { cards };
	return line;
}
