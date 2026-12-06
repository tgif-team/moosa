import { z } from "zod";
import { createGoalSchema } from "./goal";

export const GOAL_CHAT_MAX = 300;

export const goalDraftsMessageSchema = z.object({
	type: z.literal("goal_drafts"),
	goals: z.array(createGoalSchema).min(1).max(3),
	body: z.string().min(1).max(600).optional(),
});

export const goalFollowUpSchema = z.object({
	type: z.literal("goal_follow_up"),
	body: z.string().min(1).max(600),
});

export const goalUsedSchema = z.object({
	type: z.literal("goal_used"),
	seq: z.number().int().nonnegative(),
	card: z.number().int().min(0).max(2),
	title: z.string().min(1).max(300),
	replaced: z.string().min(1).max(300).optional(),
	/** The new goal is a saving goal: the done line says so (#227). */
	saving: z.literal(true).optional(),
});

export const goalChatMessageSchema = z.discriminatedUnion("type", [
	goalDraftsMessageSchema,
	goalFollowUpSchema,
	goalUsedSchema,
]);

export type GoalDraftsMessage = z.infer<typeof goalDraftsMessageSchema>;
export type GoalFollowUp = z.infer<typeof goalFollowUpSchema>;
export type GoalUsed = z.infer<typeof goalUsedSchema>;
export type GoalChatMessage = z.infer<typeof goalChatMessageSchema>;

export function parseGoalChat(content: string): GoalChatMessage | null {
	let json: unknown;
	try {
		json = JSON.parse(content);
	} catch {
		return null;
	}
	const parsed = goalChatMessageSchema.safeParse(json);
	return parsed.success ? parsed.data : null;
}
