import { seedUser as seedUserV1 } from "./v1";
import { seedUserV2 } from "./v2";

export { buildGymMembership, buildPersona, localDate } from "./v1";
export { buildPersonaV2, merchantKeyOf } from "./v2/persona";

export const SEED_VERSIONS = ["v1", "v2"] as const;
export type SeedVersion = (typeof SEED_VERSIONS)[number];
export const LATEST_SEED: SeedVersion = "v2";

const SEEDS = { v1: seedUserV1, v2: seedUserV2 };

export const seedVersionOf = (value: string | undefined) =>
	SEED_VERSIONS.find((v) => v === value);

export function seedUser(
	userId: string,
	now = new Date(),
	version: SeedVersion = LATEST_SEED,
): Promise<Awaited<ReturnType<typeof seedUserV1>>> {
	return SEEDS[version](userId, now);
}
