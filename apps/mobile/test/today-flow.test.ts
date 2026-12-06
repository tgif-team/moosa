import assert from "node:assert/strict";
import { test } from "node:test";
import type { GoalCheckIn, Money, TimelineItem } from "@moosa/shared";
import { formatMoney } from "../lib/display.ts";
import {
	currentTask,
	goalsLine,
	isFresh,
	moneyLine,
	moneyTitle,
	moosaStep,
	pendingTasks,
	type TaskKey,
	type TaskState,
} from "../lib/today-flow.ts";

const ft = (amount: string): Money => ({ amount, currency: "HUF" });

function state(on: Partial<TaskState>): TaskState {
	return {
		day: false,
		who: false,
		checkin: false,
		week: false,
		trained: false,
		...on,
	};
}

function limit(
	label: string,
	status: "under_pace" | "on_pace" | "over_pace" | "over_cap",
): GoalCheckIn {
	return {
		type: "limit",
		goalId: label,
		label,
		subject: "delivery",
		period: "week",
		periodStart: "2026-12-01",
		periodEnd: "2026-12-07",
		cap: ft("15000"),
		spentSoFar: ft("8200"),
		evenPaceToDate: ft("6000"),
		yesterday: ft("1000"),
		yesterdayShareOfCap: 0.07,
		status,
		todayRoom: ft("1000"),
		daysLeft: 3,
		transactionIds: [],
	} as unknown as GoalCheckIn;
}

function swap(
	label: string,
	status: "on_track" | "slipping" | "no_data",
): GoalCheckIn {
	return {
		type: "swap",
		goalId: label,
		label,
		avoid: "taxi",
		prefer: "tram",
		periodStart: "2026-12-01",
		periodEnd: "2026-12-07",
		avoidCount: 1,
		preferCount: 3,
		yesterdayAvoid: 0,
		yesterdayPrefer: 1,
		status,
		transactionIds: [],
	} as unknown as GoalCheckIn;
}

function item(amount: string, fixedCost = false): TimelineItem {
	return { money: ft(amount), fixedCost } as unknown as TimelineItem;
}

test("pending tasks keep the fixed order and drop the false ones", () => {
	assert.deepEqual(pendingTasks(state({})), []);
	assert.deepEqual(
		pendingTasks(
			state({ trained: true, day: true, checkin: true, who: true, week: true }),
		),
		["day", "who", "checkin", "week", "trained"],
	);
	assert.deepEqual(pendingTasks(state({ trained: true, who: true })), [
		"who",
		"trained",
	]);
});

test("the current task is the first pending one", () => {
	const never = () => false;
	assert.equal(currentTask(["who", "week"], null, never), "who");
	assert.equal(currentTask([], null, never), null);
});

test("a held task stays while it is pending", () => {
	assert.equal(
		currentTask(["day", "week"], "week", () => false),
		"week",
	);
});

test("a held task that is no longer pending stays while it holds", () => {
	const holds = (key: TaskKey) => key === "day";
	assert.equal(currentTask(["who"], "day", holds), "day");
	assert.equal(currentTask([], "day", holds), "day");
});

test("a held task moves on once it stops holding", () => {
	assert.equal(
		currentTask(["who", "week"], "day", () => false),
		"who",
	);
	assert.equal(
		currentTask([], "day", () => false),
		null,
	);
});

test("no goals, no goals line", () => {
	assert.equal(goalsLine([], "Yesterday"), null);
});

test("the goals line leads with the goal that needs the most attention", () => {
	const line = goalsLine(
		[limit("calm", "on_pace"), limit("hot", "over_cap")],
		"Yesterday",
	);
	assert.ok(line?.startsWith("Hot:"), line ?? "");
	assert.ok(line?.endsWith(", and 1 more"));

	const pace = goalsLine(
		[limit("calm", "on_pace"), limit("fast", "over_pace")],
		"Yesterday",
	);
	assert.ok(pace?.startsWith("Fast:"), pace ?? "");

	const slip = goalsLine(
		[swap("steady", "on_track"), swap("loose", "slipping")],
		"Yesterday",
	);
	assert.ok(slip?.startsWith("Loose:"), slip ?? "");
});

test("a single goal has no 'more' and extra goals are counted", () => {
	const one = goalsLine([limit("solo", "on_pace")], "Yesterday");
	assert.ok(one && !one.includes("more"));
	const three = goalsLine(
		[limit("a", "on_pace"), limit("b", "on_pace"), swap("c", "on_track")],
		"Yesterday",
	);
	assert.ok(three?.endsWith(", and 2 more"), three ?? "");
});

test("the goals line never has a middle dot", () => {
	const all = [
		limit("a", "over_cap"),
		limit("b", "under_pace"),
		swap("c", "slipping"),
		swap("d", "no_data"),
	];
	for (const lead of all) {
		const line = goalsLine([lead, ...all], "Today");
		assert.ok(line && !line.includes("·"), line ?? "");
	}
});

test("no everyday purchases: empty day or only fixed costs", () => {
	assert.equal(moneyLine([], null), "No everyday purchases");
	assert.equal(
		moneyLine([item("120000", true), item("5000", true)], null),
		"No everyday purchases",
	);
});

test("one purchase is singular, several are summed, fixed costs left out", () => {
	assert.equal(
		moneyLine([item("1")], null),
		`1 purchase, ${formatMoney(ft("1"))}`,
	);
	assert.equal(
		moneyLine([item("1500"), item("2500"), item("90000", true)], null),
		`2 purchases, ${formatMoney(ft("4000"))}`,
	);
});

test("the month adds a second line, left or over", () => {
	assert.equal(
		moneyLine([item("1500")], { left: ft("20000"), over: false }),
		`1 purchase, ${formatMoney(ft("1500"))}\n${formatMoney(ft("20000"))} left this month`,
	);
	assert.equal(
		moneyLine([], { left: ft("3000"), over: true }),
		`No everyday purchases\n${formatMoney(ft("3000"))} over this month`,
	);
});

test("the money title names the day", () => {
	assert.equal(moneyTitle("Yesterday"), "Yesterday's money");
});

test("Moosa's step: none without a tip or for an older day", () => {
	assert.equal(moosaStep(null, "Yesterday"), null);
	assert.equal(moosaStep("", "Today"), null);
	assert.equal(moosaStep("cook at home", "older"), null);
});

test("Moosa's step labels the day and capitalises the text", () => {
	assert.deepEqual(moosaStep("cook at home", "Yesterday"), {
		label: "For today",
		text: "Cook at home",
	});
	assert.deepEqual(moosaStep("walk instead", "Today"), {
		label: "For tomorrow",
		text: "Walk instead",
	});
});

test("a message is fresh for a day and a half, never when the date is broken", () => {
	const now = Date.parse("2026-12-06T12:00:00Z");
	assert.equal(isFresh("2026-12-06T11:00:00Z", now), true);
	assert.equal(isFresh("2026-12-04T12:00:00Z", now), false);
	assert.equal(isFresh("not a date", now), false);
});
