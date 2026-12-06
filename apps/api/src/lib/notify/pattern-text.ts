/**
 * The words of a pattern heads-up, built in code from the pattern's own
 * numbers: no model. It is read on a lock screen, so no merchant of the
 * user's and no amount of theirs is in it. Pure.
 */

import { categoryWords, type Pattern } from "@moosa/shared";
import { BANNED_WORDS } from "../review/insight";

const MAX_BODY = 300;
const MAX_GOAL_WORDS = 100;

const banned = (text: string) => {
	const words = new Set(text.toLowerCase().match(/[a-z]+/g) ?? []);
	return BANNED_WORDS.some((w) => words.has(w));
};

/** Whole sentences only, as many as fit. */
function fitting(text: string): string {
	let out = "";
	for (const sentence of text.split(/(?<=[.!?])\s+/)) {
		const next = out ? `${out} ${sentence}` : sentence;
		if (next.length > MAX_BODY) break;
		out = next;
	}
	return out || text.slice(0, MAX_BODY);
}

/** Null when the text would break the tone rules. */
export function patternBody(
	pattern: Pick<
		Pattern,
		| "care"
		| "sentence"
		| "matched"
		| "of"
		| "situation"
		| "category"
		| "typicalTime"
	>,
	goalWords: string | null,
): string | null {
	const { matched, of, situation, category, typicalTime } = pattern;
	// Care patterns (#145) keep their own credit-first words.
	const base = pattern.care
		? fitting(pattern.sentence)
		: fitting(
				`Heads-up: ${matched} of your last ${of} ${situation.label} included ${categoryWords(category)}${typicalTime ? `, usually around ${typicalTime}` : ""}.`,
			);
	if (banned(base)) return null;
	if (!goalWords || banned(goalWords)) return base;
	const quoted = `${base} (You said: "${goalWords.slice(0, MAX_GOAL_WORDS)}")`;
	return quoted.length <= MAX_BODY ? quoted : base;
}
