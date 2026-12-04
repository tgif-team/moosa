import { z } from "zod";
import { dateTimeSchema, idSchema } from "./common";

export const contextSnapshotSchema = z.object({
	transactionId: idSchema,
	hoursBooked: z.number().min(0),
	lastEventEnd: dateTimeSchema.nullable(),
	workoutToday: z.boolean(),
	hoursSinceLastFoodPurchase: z.number().min(0).nullable(),
	deadlineWithin48h: z.boolean(),
	timeOfDay: z.enum(["morning", "afternoon", "evening", "night"]),
	weekday: z.enum(["mon", "tue", "wed", "thu", "fri", "sat", "sun"]),
	locationType: z.enum(["campus", "home", "gym", "other"]),
});

export type ContextSnapshot = z.infer<typeof contextSnapshotSchema>;
