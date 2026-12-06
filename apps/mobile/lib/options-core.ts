// The options screen's words and links, without the phone's modules so they
// can be tested in Node. Voice: docs/DESIGN.md.

/** A map search for the place by name, in Apple Maps on iOS. */
export function mapsUrl(name: string, os: string): string {
	const query = encodeURIComponent(`${name}, Budapest`);
	return os === "ios"
		? `https://maps.apple.com/?q=${query}`
		: `https://www.google.com/maps/search/?api=1&query=${query}`;
}

/**
 * Whether the places are measured from campus: always without a position, and
 * also when nothing fits near the phone and the server picks near campus
 * instead. Only the server's line says which ("... walk from campus.").
 */
export function fromCampus(
	options: readonly { line: string }[],
	located: boolean,
): boolean {
	return !located || options.some((o) => /walk from campus/.test(o.line));
}

export function walkLabel(minutes: number, campus: boolean): string {
	return campus ? `${minutes} min walk from campus` : `${minutes} min walk`;
}

/** Why the places are near campus; null when they are near the phone. */
export function campusNote(
	campus: boolean,
	located: boolean,
	switchOn: boolean | undefined,
): string | null {
	if (!campus) return null;
	if (located)
		return "Nothing on Moosa's list fits near you right now, so these are near campus.";
	return switchOn === false
		? "Your location is off, so Moosa looked near campus. You can turn it on in Settings."
		: "Moosa couldn't get your location just now, so it looked near campus.";
}
