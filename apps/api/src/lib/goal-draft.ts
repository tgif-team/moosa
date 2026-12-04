// Goal text -> 1-3 goal drafts (#8), or a friendly follow-up when the text is
// too vague. The follow-up lives here, not in the shared contract.
import {
	CATEGORY_PRESETS,
	type CreateGoal,
	createGoalSchema,
} from "@moosa/shared";
import { z } from "zod";
import { generateStructured } from "./llm";

export type GoalDraftResult = { goals: CreateGoal[] } | { followUp: string };

export const FOLLOW_UP =
	"Tell me one thing you'd like to change about how you spend. For example: “less delivery” or “save 100000 Ft by summer”.";

const replySchema = z.object({
	goals: z.array(createGoalSchema).max(3),
	followUp: z.string().nullable(),
});

type Reply = z.infer<typeof replySchema>;

const TASK = [
	"Turn the user's words about money into 1-3 goals. The words may be in any language.",
	"Types: limit (spend at most `cap` per period on `subject`), swap (in `situation`, choose `prefer` instead of `avoid`), save_toward (save `target` by date `by`).",
	`Write subject, situation, avoid and prefer in short English. Where one fits, use these categories for subject, avoid and prefer: ${CATEGORY_PRESETS.join(", ")}.`,
	"A wish to change habits in a situation (for example on gym days) is a swap; wanting to spend less on something is a limit. One sentence can hold both.",
	"Money is in HUF unless the user says otherwise. If no amount is given for a limit, suggest a realistic one.",
	"Only create save_toward when the user gives an amount. `by` must be after `today`.",
	"Copy the user's words into originalWords.",
	"If the words are vague or not about money, return no goals and put one friendly question in English in followUp. Otherwise followUp is null.",
].join("\n");

const plain = (text: string) =>
	text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

// [category, English and accent-free Hungarian words, suggested weekly cap]
const TOPICS: [string, RegExp, number][] = [
	["delivery", /deliver|takeaway|wolt|foodora|rendel/, 10000],
	["fast_food", /junk|fast ?food|burger|mcdonald|kfc|gyorskaj|gyorsetel/, 8000],
	["coffee", /coffee|\bkave/, 5000],
	["bars", /\bbars?\b|drinks|drinking|alcohol|\bbeer|\bbuli|\bpia/, 10000],
	["shopping", /shopping|clothes|\bruha|don'?t need/, 15000],
	["restaurant", /restaurant|eating out|etterem/, 10000],
	["entertainment", /cinema|\bgames?\b|gaming|\bmozi|\bjatek/, 8000],
	["transport", /\btaxi|\buber\b/, 8000],
];

/** The first money-sized number: "200000", "200 000", "200k", "200 ezer". */
function amountIn(text: string): number | null {
	const match = /(\d{1,3}(?:[ .,]\d{3})+|\d+)\s*(k\b|ezer\b)?/.exec(text);
	if (!match) return null;
	const value = Number(match[1]?.replace(/\D/g, "")) * (match[2] ? 1000 : 1);
	return value >= 500 ? value : null;
}

const monthsAfter = (today: string, months: number) => {
	const date = new Date(`${today}T12:00:00Z`);
	date.setUTCMonth(date.getUTCMonth() + months);
	return date.toISOString().slice(0, 10);
};

/** Keyword rules, used when there is no AI key or the model fails. */
export function ruleDraft(text: string, today: string): Reply {
	const words = plain(text);
	const amount = amountIn(words);
	const money = (n: number) => ({ amount: String(n), currency: "HUF" });
	const goals: CreateGoal[] = [];

	if (/\bsav(e|ing)\b|sporol|felretenni|megtakarit/.test(words) && amount) {
		goals.push({
			type: "save_toward",
			originalWords: text,
			target: money(amount),
			by: monthsAfter(today, 6),
		});
		return { goals, followUp: null };
	}

	const topic = TOPICS.find(([, pattern]) => pattern.test(words));
	const gym = /\bgym|workout|training|\bedz|konditerem/.test(words);
	if (gym && (topic || /eat|healthier|\bevo|\benni|etkez/.test(words)))
		goals.push({
			type: "swap",
			originalWords: text,
			situation: "gym day",
			avoid: topic?.[0] ?? "fast_food",
			prefer: "groceries",
		});
	if (topic) {
		const monthly = /month|havi|honap/.test(words);
		goals.push({
			type: "limit",
			originalWords: text,
			subject: topic[0],
			cap: money(amount ?? topic[2] * (monthly ? 4 : 1)),
			period: monthly ? "month" : "week",
		});
	}
	return { goals, followUp: goals.length ? null : FOLLOW_UP };
}

// The schema allows a zero amount or a past date; neither is a usable goal.
const usable = (goal: CreateGoal, today: string) => {
	if (goal.type === "limit") return Number(goal.cap.amount) > 0;
	if (goal.type === "save_toward")
		return Number(goal.target.amount) > 0 && goal.by > today;
	return true;
};

export async function draftGoals(
	text: string,
	today: string,
): Promise<GoalDraftResult> {
	const reply = await generateStructured({
		task: TASK,
		input: { text, today, currency: "HUF" },
		schema: replySchema,
		fallback: ruleDraft(text, today),
	});
	const goals = reply.goals
		.filter((goal) => usable(goal, today))
		// The user's own words are kept as typed, whatever the model returned.
		.map((goal) => ({ ...goal, originalWords: text }));
	return goals.length
		? { goals }
		: { followUp: reply.followUp?.trim() || FOLLOW_UP };
}
