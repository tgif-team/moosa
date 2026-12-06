import type { ZodType } from "zod";
import { generateStructured } from "./llm";

/**
 * Glue between feature seams and the shared Mistral client (`./llm`).
 *
 * The client never says whether it answered for real: with no key, on a
 * timeout, on an error or on invalid output it returns the caller's
 * `fallback`. Users must never see that fallback as if it were model text,
 * so seams ask through `askOrNull`, which passes a private sentinel as the
 * fallback and turns it back into `null` (the seam's "use the rules" signal).
 */

export type StructuredClient = typeof generateStructured;

/**
 * The client exposes no "live" flag; it goes to mock mode exactly when
 * `MISTRAL_API_KEY` is empty or unset (read at call time), so we check the
 * same variable the same way.
 */
export const llmIsLive = (): boolean => Boolean(process.env.MISTRAL_API_KEY);

export type SeamDeps = {
	client?: StructuredClient;
	isLive?: () => boolean;
};

/** The model's schema-valid answer, or null when not live or it fell back. */
export async function askOrNull<T>(
	opts: {
		task: string;
		input: Record<string, unknown>;
		schema: ZodType<T>;
		temperature?: number;
		model?: string;
		budgetMs?: number;
	},
	deps: SeamDeps = {},
	signal?: AbortSignal,
): Promise<T | null> {
	if (!(deps.isLive ?? llmIsLive)()) return null;
	const miss = {} as T;
	const out = await (deps.client ?? generateStructured)<T>({
		...opts,
		fallback: miss,
	});
	if (out === miss || signal?.aborted) return null;
	return out;
}
