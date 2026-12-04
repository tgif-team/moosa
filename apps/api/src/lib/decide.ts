import { z } from "zod";

const BASE_URL = "https://api.berget.ai/v1";
const MODEL = "clef-flash";
const BUDGET_MS = 5_000;
const MAX_ATTEMPTS = 2;

export type Question =
	| {
			type: "noul";
			instructions: string;
			criteria?: { false?: string; true?: string };
	  }
	| {
			type: "choice";
			criteria: Record<string, string | null>;
			instructions?: string;
	  }
	| { type: "score"; criteria: string[]; instructions?: string };

export type Answer =
	| { type: "noul"; noul: number }
	| {
			type: "choice";
			choice: string;
			confidence: number;
			probabilities: Record<string, number>;
	  }
	| { type: "score"; score: number; confidence: number };

const responseSchema = z.object({
	answers: z.record(
		z.string(),
		z.discriminatedUnion("type", [
			z.object({ type: z.literal("noul"), noul: z.number().min(0).max(1) }),
			z.object({
				type: z.literal("choice"),
				choice: z.string(),
				confidence: z.number(),
				probabilities: z.record(z.string(), z.number()),
			}),
			z.object({
				type: z.literal("score"),
				score: z.number(),
				confidence: z.number(),
			}),
		]),
	),
});

export async function decide<Q extends Record<string, Question>>(opts: {
	state: unknown;
	questions: Q;
	fallback: { [K in keyof Q]: Answer & { type: Q[K]["type"] } };
}): Promise<{ [K in keyof Q]: Answer & { type: Q[K]["type"] } }> {
	const key = process.env.DECISION_API_KEY;
	const give = (reason: string) => {
		console.warn("[decide] fallback:", reason);
		return opts.fallback;
	};
	if (!key) return give("no DECISION_API_KEY");

	const base = process.env.DECISION_BASE_URL || BASE_URL;
	const model = process.env.DECISION_MODEL || MODEL;
	let reason = "";
	try {
		const signal = AbortSignal.timeout(BUDGET_MS);
		for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
			let res: Response;
			let text: string;
			try {
				res = await fetch(`${base}/systemone`, {
					method: "POST",
					headers: {
						Authorization: `Bearer ${key}`,
						"Content-Type": "application/json",
					},
					body: JSON.stringify({
						model,
						state: opts.state,
						questions: opts.questions,
					}),
					signal,
				});
				text = await res.text();
			} catch (error) {
				const name = (error as { name?: unknown } | null)?.name;
				if (name === "TimeoutError" || name === "AbortError")
					return give("timeout");
				reason = `network ${(error as Error).message}`;
				continue;
			}

			if (!res.ok) {
				reason = `http ${res.status} ${text.slice(0, 200)}`;
				if (res.status < 500) return give(reason);
				continue;
			}

			let parsed: z.ZodSafeParseResult<z.infer<typeof responseSchema>>;
			try {
				parsed = responseSchema.safeParse(JSON.parse(text));
			} catch {
				return give("not valid JSON");
			}
			if (!parsed.success) return give("invalid output");
			const { answers } = parsed.data;
			for (const [name, question] of Object.entries(opts.questions)) {
				const answer = answers[name];
				if (answer?.type !== question.type)
					return give(`missing or wrong answer for ${name}`);
				if (
					answer.type === "choice" &&
					question.type === "choice" &&
					!(answer.choice in question.criteria)
				)
					return give(`unknown choice for ${name}`);
			}
			return answers as ReturnType<typeof give>;
		}
		return give(reason);
	} catch (error) {
		return give(`error ${(error as Error).message}`);
	}
}
