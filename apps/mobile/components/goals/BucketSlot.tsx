import type { Goal } from "@moosa/shared";

// #269's place on the Goals tab: a trip's bucket card sits here, under the
// goal cards. Goals passes the user's goals; #269 renders its own card (its
// bucket is a saving goal linked from the day plan) and returns null when
// there is none. Nothing else on Goals needs to change for it.
export function GoalsBucketSlot(_: { goals: Goal[] }) {
	return null;
}
