import assert from "node:assert/strict";
import { test } from "node:test";
import {
	bankAiSetting,
	bankConsent,
	beforeRows,
	WHERE_IT_GOES_NO_AI,
} from "../lib/onboarding/bank-consent.ts";

test("each bank button saves its aiUsesPurchaseDetails setting", () => {
	assert.deepEqual(bankAiSetting(true), { aiUsesPurchaseDetails: true });
	assert.deepEqual(bankAiSetting(false), { aiUsesPurchaseDetails: false });
});

test("with the AI on, Before you go keeps the approved rows word for word", () => {
	assert.equal(beforeRows(true), bankConsent.rows);
	assert.equal(beforeRows(null), bankConsent.rows);
});

test("without AI, only Where it goes changes, and it names no AI reading", () => {
	const rows = beforeRows(false);
	assert.equal(rows.length, bankConsent.rows.length);
	rows.forEach((row, i) => {
		assert.equal(row.title, bankConsent.rows[i]?.title);
		if (row.title === "Where it goes") {
			assert.equal(row.body, WHERE_IT_GOES_NO_AI);
			assert.doesNotMatch(row.body, /Mistral/);
		} else assert.equal(row.body, bankConsent.rows[i]?.body);
	});
	assert.equal(
		WHERE_IT_GOES_NO_AI,
		"Your purchases are stored on Moosa's server. Only nudges use the AI, with your day's spending and usual spending categories, never shop names. You can turn this on in Settings.",
	);
});
