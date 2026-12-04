import type { Goal } from "@moosa/shared";

/**
 * Seam for the user's goals. TODO(#8): the goals table/API is not on main
 * yet. Replace this body with a query on the goals table (mapped to the
 * shared `Goal` shape) once #8 lands. Until then every pause has no goals,
 * so alignment is "neutral" unless tests inject goals directly.
 */
export async function getUserGoals(_userId: string): Promise<Goal[]> {
	return [];
}
