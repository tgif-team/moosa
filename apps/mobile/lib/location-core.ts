// The location switch (#147), without the phone's modules so it can be
// tested in Node. location.ts plugs in expo-location and SecureStore.

export type Position = { lat: number; lng: number };

/** Where the switch lives on this phone. Never sent to the server. */
export const LOCATION_SWITCH_KEY = "location-switch";

/** How long Moosa waits for a position before speaking up without one. */
export const POSITION_TIMEOUT_MS = 4000;

/** A last known position older than this is not used. */
export const LAST_KNOWN_MAX_AGE_MS = 10 * 60_000;

export type PositionSource = {
	switchOn: () => Promise<boolean>;
	permitted: () => Promise<boolean>;
	lastKnown: () => Promise<Position | null>;
	current: () => Promise<Position | null>;
};

const valid = (p: Position | null | undefined): p is Position =>
	!!p &&
	Number.isFinite(p.lat) &&
	Number.isFinite(p.lng) &&
	Math.abs(p.lat) <= 90 &&
	Math.abs(p.lng) <= 180;

/**
 * The phone's position, or null: switch off, no permission, no fix within
 * the timeout, or any error. Never throws.
 */
export async function readPosition(
	source: PositionSource,
	timeoutMs = POSITION_TIMEOUT_MS,
): Promise<Position | null> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const timeout = new Promise<null>((resolve) => {
		timer = setTimeout(() => resolve(null), timeoutMs);
	});
	const read = (async () => {
		if (!(await source.switchOn())) return null;
		if (!(await source.permitted())) return null;
		const last = await source.lastKnown();
		if (valid(last)) return { lat: last.lat, lng: last.lng };
		const now = await source.current();
		return valid(now) ? { lat: now.lat, lng: now.lng } : null;
	})().catch(() => null);
	try {
		return await Promise.race([read, timeout]);
	} finally {
		clearTimeout(timer);
	}
}

/** Wording for the switch in Settings, Privacy. Voice: docs/DESIGN.md. */
export const locationCopy = {
	label: "Use your location when Moosa speaks up",
	what: "When this is on, Moosa checks where your phone is when you open the app, so if it speaks up it can name a cheaper place a short walk away. Your location goes to Moosa's server only for that pick and is never stored.",
	denied:
		"Moosa can't use your location yet. You can allow it in iOS Settings, under Moosa, then turn this on again.",
	/** The onboarding screen has no switch, so it says "later" instead. */
	deniedStep:
		"Moosa can't use your location yet. You can allow it later in iOS Settings.",
} as const;

/** What the location switch means right now. */
export function locationSwitchNote(on: boolean): string {
	return on
		? "If you turn it off, Moosa names places near campus instead."
		: "It's off: Moosa names places near campus instead.";
}
