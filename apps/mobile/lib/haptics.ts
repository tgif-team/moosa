// What the phone's tap engine says on Today (#101). Both are empty until #103
// adds expo-haptics, so screens can call them today and feel them later.
// A haptic goes with something the user did, in the same frame as what they
// see change, and it is never the only feedback.

/** One answer chosen on the day card. */
export function tap(): void {
	// #103
}

/** The day's last answer landing: the score is settled. */
export function settled(): void {
	// #103
}
