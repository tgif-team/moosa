import { z } from "zod";

export const createPostSchema = z.object({
	title: z.string().min(1).max(200),
});

export type CreatePost = z.infer<typeof createPostSchema>;
