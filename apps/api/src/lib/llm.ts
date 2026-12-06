import { type ZodType, z } from "zod";
import { TONE_RULES } from "./tone";

const MODEL = "mistral-small-latest";
const URL = "https://api.mistral.ai/v1/chat/completions";
const BUDGET_MS = 10_000;
const MAX_ATTEMPTS = 2;

function readContent(text: string): string | undefined {
	try {
		const content = (
			JSON.parse(text) as { choices?: { message?: { content?: unknown } }[] }
		).choices?.[0]?.message?.content;
		return typeof content === "string" ? content : undefined;
	} catch {
		return undefined;
	}
}

export async function generateStructured<T>(opts: {
	task: string;
	input: Record<string, unknown>;
	schema: ZodType<T>;
	fallback: T;
	temperature?: number;
	model?: string;
	/** Time for the whole call, retries included; 10 s unless a feature needs more. */
	budgetMs?: number;
}): Promise<T> {
	const key = process.env.MISTRAL_API_KEY;
	if (!key) {
		console.warn("[llm] fallback:", "no MISTRAL_API_KEY");
		return opts.fallback;
	}

	const give = (reason: string): T => {
		console.warn("[llm] fallback:", reason);
		return opts.fallback;
	};
	let reason = "";
	try {
		const signal = AbortSignal.timeout(opts.budgetMs ?? BUDGET_MS);
		const schema = z.toJSONSchema(opts.schema);
		const messages: { role: string; content: string }[] = [
			{ role: "system", content: `${TONE_RULES}\n\n${opts.task}` },
			{ role: "user", content: JSON.stringify(opts.input) },
		];
		for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
			let res: Response;
			let text: string;
			try {
				res = await fetch(URL, {
					method: "POST",
					headers: {
						Authorization: `Bearer ${key}`,
						"Content-Type": "application/json",
					},
					body: JSON.stringify({
						model: opts.model ?? MODEL,
						temperature: opts.temperature ?? 0,
						response_format: {
							type: "json_schema",
							json_schema: {
								name: "output",
								strict: true,
								schema,
							},
						},
						messages,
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

			const raw = readContent(text);
			let detail = "no content";
			if (raw !== undefined) {
				try {
					const parsed = opts.schema.safeParse(JSON.parse(raw));
					if (parsed.success) return parsed.data;
					detail = z.prettifyError(parsed.error);
				} catch {
					detail = "not valid JSON";
				}
			}
			reason = "invalid output";
			if (raw !== undefined) messages.push({ role: "assistant", content: raw });
			messages.push({
				role: "user",
				content: `That reply was invalid: ${detail}. Reply again with JSON that matches the schema.`,
			});
		}
		return give(reason);
	} catch (error) {
		return give(`error ${(error as Error).message}`);
	}
}
