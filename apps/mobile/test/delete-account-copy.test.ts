import assert from "node:assert/strict";
import { test } from "node:test";
import {
	deleteAccountCopy,
	deletionDate,
	keptMessage,
	pendingScreen,
	requestedAlert,
} from "../lib/delete-account-copy";

// 12 Dec 2026, 15:00 UTC: 16:00 in Budapest, the same day.
const deleteAt = "2026-12-12T15:00:00.000Z";

test("the deadline reads as a plain date", () => {
	assert.equal(deletionDate(deleteAt), "12 December 2026");
});

test("after asking: the date and how to undo, nothing else when the bank ended", () => {
	const alert = requestedAlert({
		deletion: { deleteAt },
		bank: { notEnded: 0 },
	});
	assert.equal(alert.title, "Your data will be deleted on 12 December 2026");
	assert.equal(
		alert.message,
		"You're signed out. To keep your account, sign in again before 12 December 2026.",
	);
});

test("a bank session that couldn't be ended is named", () => {
	const { message } = requestedAlert({
		deletion: { deleteAt },
		bank: { notEnded: 2 },
	});
	assert.match(message, /end 2 bank connections/);
	assert.equal(message.split("\n\n").length, 2);
});

test("the waiting screen mentions the bank only if one was ended", () => {
	assert.equal(pendingScreen({ deleteAt, banksEnded: 0 }).bank, null);
	assert.match(
		pendingScreen({ deleteAt, banksEnded: 1 }).bank ?? "",
		/Connect your bank again in Settings/,
	);
	assert.match(keptMessage(1), /Connect your bank again in Settings/i);
	assert.doesNotMatch(keptMessage(0), /bank/);
});

test("the confirmation promises 7 days and the undo, nothing faster", () => {
	assert.match(deleteAccountCopy.confirmMessage, /After 7 days/);
	assert.match(deleteAccountCopy.confirmMessage, /Sign in again before then/);
	assert.doesNotMatch(
		deleteAccountCopy.confirmMessage,
		/right away|immediately/,
	);
});

test("no guilt words or dot bullets", () => {
	const all = [
		...Object.values(deleteAccountCopy),
		requestedAlert({ deletion: { deleteAt }, bank: { notEnded: 1 } }).message,
		...Object.values(pendingScreen({ deleteAt, banksEnded: 1 })),
		keptMessage(1),
	].join(" ");
	assert.doesNotMatch(all, /\b(fail|bad|warning|should)\b|·|●/i);
});
