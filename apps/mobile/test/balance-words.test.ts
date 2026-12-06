import assert from "node:assert/strict";
import { test } from "node:test";
import { agoWords, sourceLine } from "../lib/balance-words";

const NOW = new Date("2026-12-06T14:30:00Z");
const ago = (ms: number) => new Date(NOW.getTime() - ms);

test("agoWords: just now, minutes, hours, yesterday, a date", () => {
	assert.equal(agoWords(ago(20_000), NOW), "just now");
	assert.equal(agoWords(ago(2 * 60_000), NOW), "2 min ago");
	assert.equal(agoWords(ago(3 * 3_600_000), NOW), "3 h ago");
	assert.equal(agoWords(ago(24 * 3_600_000), NOW), "yesterday");
	assert.equal(agoWords(ago(3 * 86_400_000), NOW), "3 Dec");
});

test("sourceLine: the bank's balance says when it was synced (#307)", () => {
	const base = {
		money: { amount: "84236.00", currency: "HUF" },
		checkDue: false,
		accounts: [],
		partial: false,
	};
	assert.equal(
		sourceLine(
			{ ...base, source: "bank", asOf: ago(2 * 60_000).toISOString() },
			NOW,
		),
		"From your bank, synced 2 min ago",
	);
	assert.equal(
		sourceLine({ ...base, source: "you", asOf: NOW.toISOString() }, NOW),
		"Counted from what you told Moosa, 15:30",
	);
	assert.equal(
		sourceLine({ ...base, source: null, asOf: null, money: null }, NOW),
		"",
	);
});
