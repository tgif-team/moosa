/**
 * The kind of a trip (#269, D2): from the title's words first. Only when
 * no word says it, and the user lets the AI read their calendar titles
 * (#65), the model picks one of five kinds from the title with people's
 * names masked. It never sees dates or amounts and never writes a number.
 */

import { type TripKind, tripKindSchema } from "@moosa/shared";
import { z } from "zod";
import { maskNames } from "../days/people";
import { askOrNull, type SeamDeps } from "../llm-seam";
import { kindFromWords } from "./forecast";

const TASK = [
	"The user named a trip or a few days away. Say which kind it is, by its usual costs.",
	'"ski": a ski or snowboard trip. "city": a city break. "beach": a lake, sea or beach stay. "festival": a festival or a concert away. "other": anything else, or unsure.',
	'"someone" stands for a person whose name Moosa hides.',
	'Return JSON {"kind": "ski" | "city" | "beach" | "festival" | "other"}.',
].join("\n");

const modelSchema = z.object({ kind: tripKindSchema });

export async function kindOf(
	title: string,
	opts: { aiAllowed: boolean; names: readonly string[] },
	deps: SeamDeps = {},
): Promise<TripKind> {
	const byWords = kindFromWords(title);
	if (byWords || !opts.aiAllowed) return byWords ?? "other";
	const answer = await askOrNull(
		{
			task: TASK,
			input: { title: maskNames(title, opts.names) },
			schema: modelSchema,
			temperature: 0,
			budgetMs: 4000,
		},
		deps,
	);
	return answer?.kind ?? "other";
}
