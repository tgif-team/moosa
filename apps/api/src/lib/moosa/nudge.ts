import { z } from "zod";
import { type Answer, decide, type Question } from "../decide";
import { askOrNull } from "../llm-seam";
import { BANNED_WORDS, numbersIn } from "../review/insight";
import type { NowContext } from "./now";
import { type GateReason, nudgeGate } from "./rules";

export const NUDGE_THRESHOLD = 0.3;
const GOAL_CONFIDENCE = 0.5;
const MAX_CHARS = 200;
const MAX_SENTENCES = 2;

export const NUDGE_TASK = [
	"Write the one short nudge Moosa sends just before a purchase the user usually makes in this situation.",
	"Input: weekday, time of day, hours booked today, whether they trained, hours since they last bought food, the usual category they buy now, the evidence line and the user's goal in their own words (may be null).",
	'body: English, at most 2 short sentences and 200 characters. Warm and specific; suggest, never forbid. If goalWords is given, end with (You said: "<goalWords>") using the exact words.',
	"Do not mention prices or any number except those in the evidence line. Do not comment on food quality, health, calories, weight or bodies.",
].join("\n");

export const nudgeSchema = z.object({ body: z.string() });

export type NudgeDecision = {
	gate: { ok: true } | { ok: false; reason: GateReason };
	speak: number | null;
	goal: { choice: string; confidence: number } | null;
	threshold: number;
	forced: boolean;
	text: "mistral" | "template" | null;
	goalWords: string | null;
	outcome: string | null;
	similar: { matched: number; of: number; label: string | null };
};

export type NudgeDeps = {
	decide?: typeof decide;
	ask?: (input: Record<string, unknown>) => Promise<{ body: string } | null>;
};

export type NudgePlan =
	| {
			send: false;
			reason: GateReason | "clef_said_no";
			decision: NudgeDecision;
	  }
	| {
			send: true;
			body: string;
			goal: { id: string; words: string } | null;
			evidence: string | null;
			decision: NudgeDecision;
	  };

export function guardNudge(
	body: string,
	input: Record<string, unknown>,
): boolean {
	if (body.length > MAX_CHARS) return false;
	if ((body.match(/[.!?](?=\s|$)/g) ?? []).length > MAX_SENTENCES) return false;
	const words = new Set(body.toLowerCase().match(/[a-z]+/g) ?? []);
	if (BANNED_WORDS.some((w) => words.has(w))) return false;
	const allowed = new Set(numbersIn(JSON.stringify(input)));
	return numbersIn(body).every((n) => allowed.has(n));
}

export function nudgeTemplate(now: NowContext, words: string | null): string {
	const outcome = now.similar.outcome;
	return (
		(now.similar.longDay ? "Long day so far. " : "") +
		(outcome
			? `Something filling before the usual ${outcome.replaceAll("_", " ")} stop?`
			: "Something filling before your usual stop?") +
		(words ? ` (You said: "${words.slice(0, 100)}")` : "")
	);
}

const askMistral = (input: Record<string, unknown>) =>
	askOrNull({ task: NUDGE_TASK, input, schema: nudgeSchema });

export async function composeNudge(
	now: NowContext,
	opts: { force: boolean },
	deps: NudgeDeps = {},
): Promise<NudgePlan> {
	// `force` (the demo button) gets past the daily limit and Clef's verdict,
	// never past a missing goal, thin evidence or "fine for me": the text says
	// "the usual stop", so the pattern has to be there.
	const gate = nudgeGate(opts.force ? { ...now, nudgesToday: 0 } : now);
	const decision: NudgeDecision = {
		gate,
		speak: null,
		goal: null,
		threshold: NUDGE_THRESHOLD,
		forced: opts.force,
		text: null,
		goalWords: null,
		outcome: now.similar.outcome,
		similar: {
			matched: now.similar.matched,
			of: now.similar.of,
			label: now.similar.label,
		},
	};
	if (!gate.ok) return { send: false, reason: gate.reason, decision };

	const { context: c, similar } = now;
	const questions = {
		speak: {
			type: "noul",
			instructions:
				"Should a friendly money companion send one short, helpful nudge to this user right now, before their likely next purchase? Say yes only if the situation clearly matches their usual pattern and a goal is at risk.",
			criteria: {
				true: "the usual situation is about to repeat and a goal is at risk",
				false: "nothing is about to happen or a nudge would be nagging",
			},
		},
		goal: {
			type: "choice",
			instructions: "Which of the user's goals is most at risk right now?",
			criteria: {
				...Object.fromEntries(now.goals.map((g) => [g.id, g.words])),
				none: null,
			},
		},
	} satisfies Record<string, Question>;
	const fallback = {
		speak: { type: "noul", noul: 0 },
		goal: { type: "choice", choice: "none", confidence: 0, probabilities: {} },
	} satisfies Record<string, Answer>;

	const answers = await (deps.decide ?? decide)({
		state: {
			weekday: c.weekday,
			timeOfDay: c.timeOfDay,
			hoursBookedToday: c.hoursBooked,
			lastEventEnd: c.lastEventEnd,
			workoutToday: c.workoutToday,
			hoursSinceLastFood: c.hoursSinceLastFoodPurchase,
			deadlineWithin48h: c.deadlineWithin48h,
			spentToday: now.spentToday,
			nudgesToday: now.nudgesToday,
			similarSituations: {
				matched: similar.matched,
				of: similar.of,
				outcome: similar.outcome,
			},
		},
		questions,
		fallback,
	});

	decision.speak = answers.speak.noul;
	decision.goal = {
		choice: answers.goal.choice,
		confidence: answers.goal.confidence,
	};
	if (decision.speak < NUDGE_THRESHOLD && !opts.force)
		return { send: false, reason: "clef_said_no", decision };

	const goal =
		answers.goal.choice !== "none" && answers.goal.confidence >= GOAL_CONFIDENCE
			? (now.goals.find((g) => g.id === answers.goal.choice) ?? null)
			: null;
	const words = goal?.words ?? null;
	decision.goalWords = words;

	const input = {
		weekday: c.weekday,
		timeOfDay: c.timeOfDay,
		hoursBooked: c.hoursBooked,
		workoutToday: c.workoutToday,
		hoursSinceLastFood: c.hoursSinceLastFoodPurchase,
		usualCategory: similar.outcome,
		evidence: similar.label,
		goalWords: words,
	};
	const drafted = await (deps.ask ?? askMistral)(input);
	const useModel = drafted !== null && guardNudge(drafted.body, input);
	decision.text = useModel ? "mistral" : "template";

	return {
		send: true,
		body: useModel ? drafted.body : nudgeTemplate(now, words),
		goal: goal ? { id: goal.id, words: goal.words } : null,
		evidence: similar.label,
		decision,
	};
}
