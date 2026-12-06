/**
 * #224: the 25-question Ask Moosa benchmark against the real model. Same
 * persona and questions as test/moosa/benchmark.test.ts; only the model is
 * real, so this shows what Mistral writes from the period report.
 *
 *   MISTRAL_API_KEY=... pnpm --filter @moosa/api exec tsx scripts/ask-benchmark.ts
 *
 * OK: the model's answer passed the guard and holds the period's key total.
 * CHECK: read it; a right answer to a narrow question may leave the total out.
 */
import {
	type AskDeps,
	answerFor,
	askDefaults,
	buildPack,
	NO_REFS,
} from "../src/lib/moosa/ask";
import type { NowContext } from "../src/lib/moosa/now";
import {
	AT,
	personaReportData,
	QUESTIONS,
	USER,
} from "../test/moosa/benchmark";

if (!process.env.MISTRAL_API_KEY) {
	console.error("Set MISTRAL_API_KEY to run the benchmark on the real model.");
	process.exit(1);
}

const now = {
	at: AT.toISOString(),
	context: {
		weekday: "Sunday",
		timeOfDay: "evening",
		hoursBooked: 0,
		lastEventEnd: null,
		workoutToday: false,
		hoursSinceLastFoodPurchase: 5,
		deadlineWithin48h: false,
	},
	goals: [],
	spentToday: { amount: "2900.00", currency: "HUF" },
	nudgesToday: 0,
	similar: { matched: 0, of: 0, outcome: null, label: null, longDay: false },
} as unknown as NowContext;
const pack = buildPack(now, null, [], []);

async function main() {
	let correct = 0;
	for (const q of QUESTIONS) {
		const thread = q.history
			? [
					{
						seq: 1,
						senderId: USER,
						time: new Date(
							AT.getTime() - q.history.minutesAgo * 60_000,
						).toISOString(),
						content: q.history.question,
					},
				]
			: [];
		const deps: Partial<AskDeps> = {
			thread: async () => thread,
			aiOn: async () => true,
			decide: (async () => ({
				topic: {
					type: "choice",
					choice: "own",
					confidence: 0.9,
					probabilities: {},
				},
			})) as unknown as AskDeps["decide"],
			loadPack: async () => ({ pack, refs: NO_REFS }),
			lookup: async () => ({}),
			deliver: async () => undefined,
			reportData: personaReportData(),
		};
		const out = await answerFor(
			USER,
			q.question,
			{ ...askDefaults(), ...deps },
			AT,
			q.history ? 2 : undefined,
		);
		const ok =
			out.by === "mistral" &&
			out.reason === "answered" &&
			out.body.replace(/ /g, " ").includes(q.key);
		if (ok) correct++;
		console.log(
			`\n## ${q.id}. ${q.question}\n${ok ? "OK" : "CHECK"} [${out.reason} by ${out.by}] ${out.body}${out.chips?.length ? `\nchips: ${out.chips.join(" | ")}` : ""}`,
		);
	}
	console.log(`\n# ${correct} of ${QUESTIONS.length} correct`);
}

void main();
