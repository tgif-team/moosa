import assert from "node:assert/strict";
import { test } from "node:test";
import { askUser, gymPush, gymTick } from "../../src/lib/gym/schedule";
import {
	answerableWeek,
	costLine,
	currentWeek,
	isAskTime,
	noneStreak,
} from "../../src/lib/gym/week";

// Sunday 6 Dec 2026, Budapest is UTC+1.
const SUNDAY_1915 = new Date("2026-12-06T18:15:00Z");

test("the question is asked on Sunday evening, Budapest time, only", () => {
	assert.equal(isAskTime(SUNDAY_1915), true);
	assert.equal(isAskTime(new Date("2026-12-06T17:45:00Z")), false, "18:45");
	assert.equal(isAskTime(new Date("2026-12-06T22:10:00Z")), false, "23:10");
	assert.equal(isAskTime(new Date("2026-12-05T18:15:00Z")), false, "Saturday");
	// Summer time: 19:15 in Budapest is 17:15 UTC.
	assert.equal(isAskTime(new Date("2026-06-07T17:15:00Z")), true);
});

test("the week is the Monday the asked week starts on", () => {
	assert.equal(currentWeek(SUNDAY_1915), "2026-11-30");
	assert.equal(currentWeek(new Date("2026-12-07T08:00:00Z")), "2026-12-07");
});

test("an answer is for this week or the one before, given as its Monday", () => {
	const monday = new Date("2026-12-07T08:00:00Z");
	assert.equal(answerableWeek(undefined, monday), "2026-12-07");
	assert.equal(answerableWeek("2026-11-30", monday), "2026-11-30");
	assert.equal(answerableWeek("2026-11-23", monday), null, "two weeks back");
	assert.equal(answerableWeek("2026-12-01", monday), null, "not a Monday");
	assert.equal(answerableWeek("2026-12-14", monday), null, "next week");
});

test("three Not this week answers in a row, newest first, make the streak", () => {
	assert.equal(noneStreak(["none", "none", "none"]), true);
	assert.equal(noneStreak(["none", "none"]), false);
	assert.equal(noneStreak(["none", "once", "none"]), false);
	assert.equal(noneStreak(["few", "none", "none", "none"]), false);
});

test("the cost line is Péter's wording with the amount, and no guilt words", () => {
	const line = costLine({ amount: "12990", currency: "HUF" });
	assert.equal(
		line,
		"Your membership is 12\u00A0990\u00A0Ft a month and you haven't been lately. Keep it, pause it, or keep going?",
	);
	for (const w of ["fail", "bad", "overspent", "warning", "waste", "should"])
		assert.ok(!line.toLowerCase().includes(w), w);
});

const sent = async () => ({ sent: true as const, devices: 1 });

const yes = {
	potentiallyTrains: async () => true,
	devices: async () => 1,
	nudgesToday: async () => 0,
	claim: async () => true,
};

test("askUser pushes the question with the week, so the tap opens the sheet", async () => {
	const pushed: unknown[] = [];
	const r = await askUser("u", SUNDAY_1915, {
		...yes,
		push: async (_u, p) => {
			pushed.push(p);
			return { sent: true, devices: 1 };
		},
	});
	assert.deepEqual(r, { asked: true, week: "2026-11-30", devices: 1 });
	assert.deepEqual(pushed, [gymPush("2026-11-30")]);
	assert.deepEqual(pushed[0], {
		body: "Did you get to the gym this week?",
		data: { type: "gym-week", week: "2026-11-30" },
	});
});

test("askUser asks nobody without a membership, without push, past the nudge limit, or twice", async () => {
	let pushes = 0;
	const push = async () => {
		pushes++;
		return { sent: true as const, devices: 1 };
	};
	const reason = async (deps: Parameters<typeof askUser>[2]) => {
		const r = await askUser("u", SUNDAY_1915, { ...yes, push, ...deps });
		return r.asked ? "asked" : r.reason;
	};
	assert.equal(
		await reason({ potentiallyTrains: async () => false }),
		"no_membership",
	);
	assert.equal(await reason({ devices: async () => 0 }), "no_push");
	assert.equal(await reason({ nudgesToday: async () => 2 }), "daily_limit");
	assert.equal(await reason({ claim: async () => false }), "already_asked");
	assert.equal(pushes, 0);
});

test("askUser keeps the week unclaimed in quiet hours, and reports what notify refused", async () => {
	let claims = 0;
	const claim = async () => {
		claims++;
		return true;
	};
	// 22:15 in Budapest: still inside the ask window.
	const late = await askUser("u", new Date("2026-12-06T21:15:00Z"), {
		...yes,
		claim,
		push: sent,
	});
	assert.deepEqual(late, { asked: false, week: "2026-11-30", reason: "quiet" });
	assert.equal(claims, 0);
	const off = await askUser("u", SUNDAY_1915, {
		...yes,
		claim,
		push: async () => ({ sent: false, reason: "off" }),
	});
	assert.deepEqual(off, { asked: false, week: "2026-11-30", reason: "off" });
});

test("gymTick does nothing outside Sunday evening", async () => {
	let looked = false;
	const r = await gymTick(new Date("2026-12-05T18:15:00Z"), {
		users: async () => {
			looked = true;
			return ["u"];
		},
	});
	assert.deepEqual(r, []);
	assert.equal(looked, false);
});

test("gymTick asks each user, and one failing user does not stop the rest", async () => {
	const r = await gymTick(SUNDAY_1915, {
		...yes,
		users: async () => ["a", "b"],
		potentiallyTrains: async (u) => {
			if (u === "a") throw new Error("db");
			return true;
		},
		push: sent,
	});
	assert.deepEqual(r, [{ asked: true, week: "2026-11-30", devices: 1 }]);
});
