import { z } from "zod";

export const LOBBY_ROOM_ID = "4f1c2a6e-8b3d-4e7a-9c15-2d6b0e9f3a71";

export const createDmSchema = z.object({
	userId: z.string().min(1).max(256),
});
