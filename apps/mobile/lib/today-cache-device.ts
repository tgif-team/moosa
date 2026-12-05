import { File, Paths } from "expo-file-system";
import { createTodayCache } from "./today-cache";

export const todayCache = createTodayCache(
	new File(Paths.document, "today-review.json"),
);
