import assert from "node:assert/strict";
import { test } from "node:test";
import { bankConsent } from "../lib/onboarding/bank-consent.ts";
import {
	aiSwitchNote,
	calendarSwitchNote,
	settingsCopy,
} from "../lib/settings-copy.ts";

test("the switch note says what off means, in both states", () => {
	for (const on of [true, false]) {
		const note = aiSwitchNote(on);
		assert.match(note, /simple rules/);
		// Nudges keep using the AI with the switch off: never claim otherwise.
		assert.doesNotMatch(note, /AI (won't|doesn't) see your purchases/);
		assert.match(note, /Nudges still use the AI/);
		assert.ok(note.length <= 200, note);
		assert.ok(!note.includes("·"), "no middle dots");
	}
	assert.match(aiSwitchNote(true), /^If you turn it off/);
	assert.match(aiSwitchNote(false), /^It's off/);
});

test("the consent row and the Settings screen tell the same story", () => {
	const where = bankConsent.rows.find((r) => r.title === "Where it goes");
	assert.ok(where);
	assert.match(where.body, /Mistral/);
	assert.match(where.body, /in Settings\.$/);
	assert.match(settingsCopy.aiWhat, /Mistral/);
	assert.equal(settingsCopy.aiSwitch, "Let the AI read your purchase details");
});

test("the approved wording is word for word", () => {
	assert.equal(
		settingsCopy.aiWhat,
		"When this is on, an AI (Mistral) reads your purchases and the notes you write to spot your habits, match them to your goals, and word your insights and Pause questions.",
	);
	assert.equal(bankConsent.connectCardTitle, "Your bank, read-only");
	assert.equal(
		bankConsent.connectButton,
		"Connect and let Moosa learn from it",
	);
	assert.equal(bankConsent.connectPlainButton, "Connect without AI");
});

test("the calendar switch: approved wording, and off says what replaces the AI", () => {
	assert.equal(settingsCopy.calendarSwitch, "Let the AI read your calendar");
	assert.equal(
		settingsCopy.calendarWhat,
		"When this is on, an AI (Mistral) reads your calendar event titles to spot birthdays, trips and other special days, so they don't count against you.",
	);
	assert.equal(
		calendarSwitchNote(false),
		"It's off: Moosa spots special days from a short word list instead.",
	);
	assert.match(calendarSwitchNote(true), /^If you turn it off/);
	for (const on of [true, false])
		assert.ok(!calendarSwitchNote(on).includes("·"), "no middle dots");
});
