import { z } from "zod";
import { idSchema } from "./common";
import { noticedHabitSchema } from "./habits";

export const knowsLineSchema = z.object({
	id: z.string().min(1),
	kind: z.enum(["habit", "pattern", "answers", "pauses", "usual"]),
	text: z.string().min(1).max(200),
	evidence: z.string().max(120).nullable(),
	source: z.string().min(1).max(120),
	effect: z.string().max(160).nullable(),
	remove: z
		.object({ type: z.enum(["habit", "pattern"]), id: idSchema })
		.nullable(),
	link: z.enum(["pauses", "patterns"]).nullable(),
});
export type KnowsLine = z.infer<typeof knowsLineSchema>;

export const knowsResponseSchema = z.object({
	lines: z.array(knowsLineSchema),
	asking: z.array(noticedHabitSchema),
});
export type KnowsResponse = z.infer<typeof knowsResponseSchema>;
