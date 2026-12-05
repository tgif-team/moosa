import assert from "node:assert/strict";
import { test } from "node:test";
import { deleteAccountCopy, deletedMessage } from "../lib/delete-account-copy";

const clean = {
	bank: { ended: 1, notEnded: 0 },
	chat: { kept: 0, erasure: "completed" as const },
};

test("a clean deletion says only that it's done", () => {
	assert.equal(deletedMessage(clean), deleteAccountCopy.done);
});

test("anything left behind is named, one line each", () => {
	const text = deletedMessage({
		bank: { ended: 0, notEnded: 2 },
		chat: { kept: 1, erasure: "waiting" },
	});
	assert.match(text, /end 2 bank connections/);
	assert.match(text, /remove 1 chat message\./);
	assert.match(text, /waiting to be removed/);
	assert.equal(text.split("\n\n").length, 4);
});

test("an erasure still running says so", () => {
	assert.match(
		deletedMessage({ ...clean, chat: { kept: 0, erasure: "in_progress" } }),
		/still removing anything you wrote/,
	);
});

test("no guilt words or dot bullets", () => {
	const all = [
		...Object.values(deleteAccountCopy),
		deletedMessage({
			bank: { ended: 0, notEnded: 1 },
			chat: { kept: 3, erasure: "waiting" },
		}),
	].join(" ");
	assert.doesNotMatch(all, /\b(fail|bad|warning|should)\b|·|●/i);
});
