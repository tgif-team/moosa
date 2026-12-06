import { z } from "zod";
import { idSchema } from "./common";
import { noticedHabitSchema } from "./habits";
import { counterpartyKeySchema, directionSchema } from "./money";

export const knowsLineSchema = z.object({
	id: z.string().min(1),
	kind: z.enum([
		"habit",
		"pattern",
		"answers",
		"pauses",
		"usual",
		"people",
		"commitment",
		"group",
		"split",
		// #268: what the user added in Your days.
		"days",
	]),
	text: z.string().min(1).max(200),
	evidence: z.string().max(120).nullable(),
	source: z.string().min(1).max(120),
	effect: z.string().max(160).nullable(),
	remove: z
		.discriminatedUnion("type", [
			z.object({ type: z.literal("habit"), id: idSchema }),
			z.object({ type: z.literal("pattern"), id: idSchema }),
			// #199: an answer about someone the user pays or is paid by.
			z.object({
				type: z.literal("person"),
				key: counterpartyKeySchema,
				direction: directionSchema,
			}),
		])
		.nullable(),
	link: z.enum(["pauses", "patterns", "group"]).nullable(),
});
export type KnowsLine = z.infer<typeof knowsLineSchema>;

export const knowsResponseSchema = z.object({
	lines: z.array(knowsLineSchema),
	asking: z.array(noticedHabitSchema),
});
export type KnowsResponse = z.infer<typeof knowsResponseSchema>;
