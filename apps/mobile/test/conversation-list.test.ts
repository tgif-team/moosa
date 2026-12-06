import assert from "node:assert/strict";
import { test } from "node:test";
import {
	type Conversation,
	grouped,
	groupOf,
	listTime,
	RESUME_MS,
	resumeTarget,
} from "../lib/conversation-list";

const now = new Date(2026, 11, 6, 15, 0).getTime();
const at = (msAgo: number) => new Date(now - msAgo).toISOString();
const conv = (id: string, msAgo: number, more: Partial<Conversation> = {}) => ({
	id,
	title: id,
	preview: null,
	screen: null,
	label: null,
	lastAt: at(msAgo),
	...more,
});
const money = { screen: "money" as const, label: "Money" };

test("opening Moosa picks up the latest conversation only when recent and about the same thing", () => {
	const recent = conv("a", 5 * 60_000, { screen: "money", label: "Money" });
	assert.equal(resumeTarget([recent], money, now), "a");
	assert.equal(resumeTarget([recent], null, now), "a");
	assert.equal(
		resumeTarget([recent], { screen: "goals", label: "Goals" }, now),
		null,
	);
	assert.equal(
		resumeTarget(
			[conv("b", RESUME_MS + 1000, { screen: "money", label: "Money" })],
			money,
			now,
		),
		null,
	);
	assert.equal(resumeTarget([], money, now), null);
	// Touch and hold always starts fresh.
	assert.equal(resumeTarget([recent], money, now, true), null);
});

test("conversations fall into day groups in order", () => {
	const list = [
		conv("now", 60_000),
		conv("y", 20 * 3_600_000),
		conv("week", 3 * 86_400_000),
		conv("old", 20 * 86_400_000),
	];
	assert.deepEqual(
		grouped(list, now).map((g) => [g.group, g.items.map((i) => i.id)]),
		[
			["Today", ["now"]],
			["Yesterday", ["y"]],
			["Previous 7 days", ["week"]],
			["Older", ["old"]],
		],
	);
	assert.equal(groupOf(at(0), now), "Today");
});

test("list times read like a chat app's", () => {
	assert.equal(listTime(at(10_000), now), "Now");
	assert.equal(listTime(at(12 * 60_000), now), "12 min");
	assert.equal(listTime(at(2 * 3_600_000), now), "13:00");
	assert.equal(listTime(at(20 * 3_600_000), now), "Yesterday");
	assert.match(
		listTime(at(3 * 86_400_000), now),
		/^(Mon|Tue|Wed|Thu|Fri|Sat|Sun)$/,
	);
	assert.equal(listTime(at(20 * 86_400_000), now), "16 Nov");
});
