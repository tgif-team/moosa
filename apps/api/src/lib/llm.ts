import { type ZodType, z } from "zod";
import { TONE_RULES } from "./tone";

const MODEL = "mistral-small-latest";
const URL = "https://api.mistral.ai/v1/chat/completions";
const BUDGET_MS = 10_000;

export async function generateStructured<T>(opts: {
	task: string;
	input: Record<string, unknown>;
	schema: ZodType<T>;
	fallback: T;
}): Promise<T> {
	const key = process.env.MISTRAL_API_KEY;
	if (!key) {
		console.warn("[llm] fallback:", "no MISTRAL_API_KEY");
		return opts.fallback;
	}

	const res = await fetch(URL, {
		method: "POST",
		headers: {
			Authorization: `Bearer ${key}`,
			"Content-Type": "application/json",
		},
		body: JSON.stringify({
			model: MODEL,
			temperature: 0,
			response_format: {
				type: "json_schema",
				json_schema: {
					name: "output",
					strict: true,
					schema: z.toJSONSchema(opts.schema),
				},
			},
			messages: [
				{ role: "system", content: `${TONE_RULES}\n\n${opts.task}` },
				{ role: "user", content: JSON.stringify(opts.input) },
			],
		}),
		signal: AbortSignal.timeout(BUDGET_MS),
	});

	if (!res.ok) {
		console.warn("[llm] fallback:", `status ${res.status}`);
		return opts.fallback;
	}

	const body = (await res.json()) as {
		choices: { message: { content: string } }[];
	};
	const parsed = opts.schema.safeParse(
		JSON.parse(body.choices[0].message.content),
	);
	if (parsed.success) return parsed.data;

	console.warn("[llm] fallback:", "invalid output");
	return opts.fallback;
}
