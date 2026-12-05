import assert from "node:assert/strict";
import { test } from "node:test";
import {
	asksCalendarAi,
	calendarAiCopy,
	calendarAiExplain,
	calendarAiSetting,
	calendarAiState,
} from "../lib/onboarding/calendar-ai.ts";

test("each calendar choice saves its aiUsesCalendar setting", () => {
	assert.deepEqual(calendarAiSetting("ai"), { aiUsesCalendar: true });
	assert.deepEqual(calendarAiSetting("plain"), { aiUsesCalendar: false });
});

test("the calendar choice wording is word for word", () => {
	assert.deepEqual(calendarAiCopy, {
		connectWithAi: "Connect and let Moosa understand my days",
		benefit: "Birthdays, trips and other special days won't count against you.",
		connectPlain: "Connect without AI",
	});
});

test("Settings asks the calendar choice only for the first calendar", () => {
	assert.equal(asksCalendarAi(0), true);
	assert.equal(asksCalendarAi(1), false);
	assert.equal(asksCalendarAi(3), false);
});

test("the calendar sheet says what the AI reads now, in both states", () => {
	assert.match(
		calendarAiState(true),
		/^An AI \(Mistral\) reads your event titles/,
	);
	assert.match(calendarAiState(false), /^No AI reads your event titles/);
	for (const on of [true, false])
		assert.ok(!calendarAiState(on).includes("·"), "no middle dots");
});

test("the explanation before the choice is the approved CONSENT.md wording", () => {
	assert.equal(
		calendarAiExplain,
		"If you let Moosa understand your days, an AI (Mistral) reads your event titles to spot birthdays, trips and other special days. You can turn this off in Settings.",
	);
});
