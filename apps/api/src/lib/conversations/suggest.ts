import { categoryWords, type MoosaViewing } from "@moosa/shared";
import { z } from "zod";
import { localDay } from "../import/values";
import { chipsFor, type ReportData } from "../moosa/report";
import { addDays } from "../score/util";

// Suggested questions for an empty Moosa conversation (#263, absorbs #256).
// The server first lists what it can answer from this user's own data (the
// candidates, each with the fact behind it). With "Let the AI read your
// purchase details" on, the model picks 4 and words them for this person and
// this screen; each must name one of the candidates, so Moosa can always
// answer it. The set shown last on this screen is remembered, and the next
// one differs. With the switch off, or no model, the rules pick.

export const SUGGESTIONS_MAX = 4;
const QUESTION_MAX = 80;

export type Candidate = {
	key: string;
	/** Moosa answers this as written. */
	question: string;
	/** What makes it personal, for the model; shop names, never a person's. */
	fact: string;
	/** Picked for the screen Moosa was opened from. */
	screen?: boolean;
};

const dayOf = (r: ReportData["rows"][number]) => localDay(r.occurredAt);
const amount = (r: ReportData["rows"][number]) => Number(r.amount);

function top<K>(
	rows: ReportData["rows"],
	key: (r: ReportData["rows"][number]) => K | null,
	minCount = 1,
): [K, number, number] | null {
	const m = new Map<K, { n: number; total: number }>();
	for (const r of rows) {
		const k = key(r);
		if (k === null) continue;
		const cur = m.get(k) ?? { n: 0, total: 0 };
		cur.n++;
		cur.total += amount(r);
		m.set(k, cur);
	}
	let best: [K, number, number] | null = null;
	for (const [k, v] of m)
		if (v.n >= minCount && (!best || v.total > best[2]))
			best = [k, v.n, v.total];
	return best;
}

const slug = (s: string) =>
	s
		.toLowerCase()
		.normalize("NFD")
		.replace(/[^a-z0-9]+/g, "-")
		.slice(0, 40);

/** "Lidl · 3 450 Ft" is the shop "Lidl". */
const shopOfLabel = (label: string) => label.split("·")[0]?.trim() || null;

/** Everything Moosa can answer for this user now, screen ones first. */
export function candidatesFor(
	data: ReportData,
	today: string,
	viewing: MoosaViewing | null,
): Candidate[] {
	const out: Candidate[] = [];
	const add = (c: Candidate) => {
		if (c.question.length > QUESTION_MAX) return;
		if (out.some((o) => o.key === c.key || o.question === c.question)) return;
		out.push(c);
	};
	const rows = data.rows.filter((r) => !r.fixedCost);
	const month = rows.filter((r) => dayOf(r) >= `${today.slice(0, 8)}01`);
	const recent = rows.filter((r) => dayOf(r) >= addDays(today, -29));
	const shopOf = (r: ReportData["rows"][number]) =>
		r.shop && r.shop !== "Bank transfer" ? r.shop : null;

	switch (viewing?.screen) {
		case "purchase": {
			const shop = shopOfLabel(viewing.label);
			if (shop)
				add({
					key: `shop-often:${slug(shop)}`,
					question: `How often do I buy at ${shop}?`,
					fact: `Opened from a purchase at ${shop}`,
					screen: true,
				});
			add({
				key: "purchase-planned",
				question: "This one was planned",
				fact: "Tells Moosa what was behind the purchase on screen",
				screen: true,
			});
			break;
		}
		case "goals":
			add({
				key: "goals-how",
				question: "How am I doing on my goals?",
				fact: "Opened from Goals",
				screen: true,
			});
			add({
				key: "goals-change",
				question: "Change one of my goals",
				fact: "Moosa drafts a goal change to confirm",
				screen: true,
			});
			break;
		case "days":
			add({
				key: "days-repeat",
				question: "What keeps repeating in my spending?",
				fact: "Opened from Your days (patterns, busy and free days)",
				screen: true,
			});
			add({
				key: "days-busy",
				question: "Do I spend more on busy days?",
				fact: "Your days compares booked and free days",
				screen: true,
			});
			break;
		case "money":
			add({
				key: "money-month",
				question: "How much did I spend this month?",
				fact: `${month.length} purchases so far this month`,
				screen: true,
			});
			break;
		case "pauses":
			add({
				key: "pauses-last",
				question: "What did I write at my last pauses?",
				fact: "Opened from Pauses",
				screen: true,
			});
			break;
		case "week":
			add({
				key: "week-how",
				question: "How did this week go?",
				fact: "Opened from Your week",
				screen: true,
			});
			break;
		case "day": {
			const d = /^(yesterday|today)$/i.test(viewing.label)
				? viewing.label.toLowerCase()
				: viewing.label;
			add({
				key: `day-why:${slug(d)}`,
				question: `Why did ${d} score the way it did?`,
				fact: `Opened from the day ${viewing.label}`,
				screen: true,
			});
			break;
		}
	}

	const shop = top(recent, shopOf, 2);
	if (shop && shop[1] >= 2)
		add({
			key: `shop-month:${slug(shop[0])}`,
			question: `How much did I spend at ${shop[0]} this month?`,
			fact: `${shop[0]} is the shop with the most spending in the last 30 days (${shop[1]} purchases)`,
		});
	// Payments to people are left out, and a category needs two purchases.
	const cat = top(
		month.filter((r) => shopOf(r) !== null),
		(r) => r.category,
		2,
	);
	if (cat && cat[1] >= 2)
		add({
			key: `category-month:${slug(cat[0])}`,
			question: `What did I spend on ${categoryWords(cat[0])} this month?`,
			fact: `${categoryWords(cat[0])} is the biggest category this month (${cat[1]} purchases)`,
		});
	const impulsive = recent.filter(
		(r) => r.said === "impulse" || r.said === "treat" || r.said === "rough_day",
	).length;
	if (impulsive >= 2)
		add({
			key: "impulse-recent",
			question: "Which purchases this month were impulse buys?",
			fact: `${impulsive} purchases in the last 30 days the user called an impulse, a treat or a rough day`,
		});
	for (const text of chipsFor(data, today, "en"))
		add({
			key: `chip:${slug(text)}`,
			question: text,
			fact: "From the user's own months and weeks",
		});
	if (rows.length > 0)
		add({
			key: "review-30",
			question: "Where did my money go in the last 30 days?",
			fact: `${recent.length} purchases in the last 30 days`,
		});
	return out;
}

/** The rules' pick: screen ones first, then the ones not shown last time. */
export function rulePick(
	candidates: Candidate[],
	lastKeys: string[],
	max = SUGGESTIONS_MAX,
): Candidate[] {
	const seen = new Set(lastKeys);
	const screen = candidates.filter((c) => c.screen);
	const fresh = candidates.filter((c) => !c.screen && !seen.has(c.key));
	const old = candidates.filter((c) => !c.screen && seen.has(c.key));
	const pick = [
		...screen.slice(0, 2),
		...fresh,
		...screen.slice(2),
		...old,
	].slice(0, max);
	return differ(pick, candidates, lastKeys, max);
}

/** Swaps one in when the set would be exactly the last one. */
export function differ(
	pick: Candidate[],
	candidates: Candidate[],
	lastKeys: string[],
	max = SUGGESTIONS_MAX,
): Candidate[] {
	const same =
		lastKeys.length > 0 &&
		pick.length === lastKeys.length &&
		pick.every((c) => lastKeys.includes(c.key));
	if (!same) return pick;
	const spare = candidates.find((c) => !pick.some((p) => p.key === c.key));
	if (spare) return [...pick.slice(0, Math.min(pick.length, max) - 1), spare];
	// Nothing else to offer: at least a different first question.
	return pick.length > 1 ? [...pick.slice(1), pick[0] as Candidate] : pick;
}

export const SUGGEST_TASK = [
	"You suggest the first questions a user could ask Moosa, their calm money companion, in a new empty conversation.",
	"Input: screen (what the user had open, or none), candidates (questions Moosa can answer from this user's own data: key, question, fact), avoid (the questions shown last time) and language.",
	`Pick ${SUGGESTIONS_MAX} candidates and word each as a short question in the user's own voice (first person, under 60 characters, sentence case, ending with a question mark unless the candidate is a statement like 'This one was planned'). Keep each one's meaning and its shop, category or day exactly, so Moosa answers it the same way. You may make it sound more personal and natural, but never add a number, a date or a name that isn't in that candidate's question.`,
	"Prefer: candidates marked for the screen first (at most two), then a mix of kinds (a shop, a category, a period, a why). Make the set feel different from avoid: choose other candidates where you can, or other wording.",
	"Return items: [{ key, question }], keys from the candidates only, each key once.",
].join("\n");

export const suggestSchema = z.object({
	items: z.array(z.object({ key: z.string(), question: z.string() })).max(8),
});

/** The model's picks that are safe to show, filled up by the rules. */
export function checkedPick(
	out: z.infer<typeof suggestSchema> | null,
	candidates: Candidate[],
	lastKeys: string[],
	lastQuestions: string[],
): { key: string; question: string }[] {
	const byKey = new Map(candidates.map((c) => [c.key, c]));
	const picked: { key: string; question: string }[] = [];
	for (const item of out?.items ?? []) {
		const c = byKey.get(item.key);
		const q = item.question.replace(/\s+/g, " ").trim();
		if (!c || picked.some((p) => p.key === c.key)) continue;
		if (q.length < 4 || q.length > QUESTION_MAX) continue;
		// No number the candidate didn't have.
		const nums = q.match(/\d+/g) ?? [];
		if (nums.some((n) => !c.question.includes(n))) continue;
		picked.push({ key: c.key, question: q });
		if (picked.length === SUGGESTIONS_MAX) break;
	}
	for (const c of rulePick(candidates, lastKeys)) {
		if (picked.length >= SUGGESTIONS_MAX) break;
		if (!picked.some((p) => p.key === c.key))
			picked.push({ key: c.key, question: c.question });
	}
	const sameText =
		lastQuestions.length > 0 &&
		picked.length === lastQuestions.length &&
		picked.every((p) => lastQuestions.includes(p.question));
	if (!sameText) return picked;
	const swapped = differ(
		picked.map((p) => byKey.get(p.key) as Candidate),
		candidates,
		lastKeys.length ? lastKeys : picked.map((p) => p.key),
	);
	return swapped.map(
		(c) =>
			picked.find((p) => p.key === c.key) ?? {
				key: c.key,
				question: c.question,
			},
	);
}
