/**
 * What "Send demo nudge" posts (#114). `force` skips Clef's verdict and the
 * daily limit: without a decision key Clef always says no. The server still
 * checks the evidence.
 */
export function demoNudgeBody(position?: { lat: number; lng: number } | null) {
	return {
		moment: "tuesday" as const,
		force: true,
		...(position ? { position } : {}),
	};
}
