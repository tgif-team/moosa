import assert from "node:assert/strict";
import { test } from "node:test";
import {
	calendarAiCopy,
	calendarAiSetting,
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
