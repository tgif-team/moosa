// The "add your own chip" rule, shared by onboarding and Settings.

export type ChipLimits = {
	maxLength: number;
	maxChips: number;
	/** Said when the list is full; the caller knows what the number counts. */
	fullMessage: string;
};

const clean = (text: string) => text.trim().replace(/\s+/g, " ");

/** The preset the words spell (case-insensitive), if any. */
export function presetFor(
	options: readonly string[],
	text: string,
): string | undefined {
	const lower = clean(text).toLowerCase();
	if (!lower) return undefined;
	return options.find((o) => o.toLowerCase() === lower);
}

/**
 * Your own words become one more chip at the end of the list. Spaces are
 * trimmed and collapsed. Blank, or already there (case-insensitive, also
 * among `reserved`, e.g. the preset chips), changes nothing. Too long or a
 * full list says why and keeps the list as it was.
 */
export function addChipWords(
	chips: readonly string[],
	text: string,
	limits: ChipLimits,
	reserved: readonly string[] = [],
): { chips: string[]; error: string | null } {
	const words = clean(text);
	const kept = [...chips];
	if (!words) return { chips: kept, error: null };
	const lower = words.toLowerCase();
	if ([...kept, ...reserved].some((c) => c.toLowerCase() === lower))
		return { chips: kept, error: null };
	if (words.length > limits.maxLength)
		return {
			chips: kept,
			error: `Keep it to ${limits.maxLength} characters or fewer.`,
		};
	if (kept.length >= limits.maxChips)
		return { chips: kept, error: limits.fullMessage };
	return { chips: [...kept, words], error: null };
}

/**
 * What "What do you do?" sends on Continue: the picked presets (in the
 * presets' order) followed by your own chips. Words still in the field count
 * as added (a preset's words pick that preset). `maxChips` is the total; a
 * full list returns `full` and sends nothing.
 */
export function chipsToSave(
	picked: readonly string[],
	own: readonly string[],
	typed: string,
	presets: readonly string[],
	limits: ChipLimits,
): { chips: string[] } | { full: string } {
	let pickedNow = presets.filter((p) => picked.includes(p));
	let mine = [...own];
	const preset = presetFor(presets, typed);
	if (preset) {
		if (!pickedNow.includes(preset)) {
			if (pickedNow.length + mine.length >= limits.maxChips)
				return { full: limits.fullMessage };
			pickedNow = presets.filter((p) => p === preset || pickedNow.includes(p));
		}
	} else {
		const added = addChipWords(
			mine,
			typed,
			{ ...limits, maxChips: limits.maxChips - pickedNow.length },
			presets,
		);
		if (added.error) return { full: added.error };
		mine = added.chips;
	}
	return { chips: [...pickedNow, ...mine] };
}

/**
 * Whether Continue must save: not when it matches what was loaded, or when
 * nothing is picked and nothing was loaded. Emptying a loaded list saves.
 */
export function needsSave(
	chips: readonly string[],
	loaded: readonly string[],
): boolean {
	return !(
		chips.length === loaded.length && chips.every((c) => loaded.includes(c))
	);
}
