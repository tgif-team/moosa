import assert from "node:assert/strict";
import { test } from "node:test";
import type { Pattern } from "@moosa/shared";
import {
	type PatternTickDeps,
	patternTick,
} from "../../src/lib/notify/pattern-schedule";
import { emptyRaw } from "../patterns/fixtures";

const NOW = new Date("2026-12-08T12:15:00+01:00");

const pattern = (id: string, category = "fast_food") =>
	({
		id,
		category,
		verdict: "none",
		typicalTime: "12:30",
		situation: {
			kind: "time_of_day",
			weekday: null,
			timeOfDay: "afternoon",
			label: "afternoons",
		},
	}) as Pattern;

function fakes(over: Partial<PatternTickDeps> = {}) {
	const sent: [string, string, string][] = [];
	let loads = 0;
	const deps: PatternTickDeps = {
		users: async () => ["a"],
		pendingDeletion: async () => new Set(),
		nudgesToday: async () => 0,
		load: async () => {
			loads++;
			return {
				patterns: [pattern("p1"), pattern("p2", "coffee")],
				data: emptyRaw(),
			};
		},
		fine: async () => new Set(),
		alreadySent: async () => false,
		send: async (userId, { patternId, day }) => {
			sent.push([userId, patternId, day]);
			return true;
		},
		...over,
	};
	return { deps, sent, loads: () => loads };
}

test("one heads-up per user per tick, with the local day", async () => {
	const { deps, sent } = fakes({ users: async () => ["a", "b"] });
	const result = await patternTick(NOW, deps);
	assert.deepEqual(sent, [
		["a", "p1", "2026-12-08"],
		["b", "p1", "2026-12-08"],
	]);
	assert.deepEqual(result, [
		{ userId: "a", patternId: "p1" },
		{ userId: "b", patternId: "p1" },
	]);
});

test("one already sent today is skipped for the next due one", async () => {
	const { deps, sent } = fakes({ alreadySent: async (_u, id) => id === "p1" });
	await patternTick(NOW, deps);
	assert.deepEqual(sent, [["a", "p2", "2026-12-08"]]);
});

test("a send that wrote nothing lets the next one try", async () => {
	const tried: string[] = [];
	const { deps } = fakes({
		send: async (_u, { patternId }) => {
			tried.push(patternId);
			return false;
		},
	});
	assert.deepEqual(await patternTick(NOW, deps), []);
	assert.deepEqual(tried, ["p1", "p2"]);
});

test("at the daily limit nothing is loaded or sent", async () => {
	const { deps, sent, loads } = fakes({ nudgesToday: async () => 2 });
	await patternTick(NOW, deps);
	assert.equal(loads(), 0);
	assert.deepEqual(sent, []);
});

test("accounts pending deletion are left alone", async () => {
	const { deps, sent } = fakes({
		users: async () => ["a", "b"],
		pendingDeletion: async () => new Set(["a"]),
	});
	await patternTick(NOW, deps);
	assert.deepEqual(
		sent.map((s) => s[0]),
		["b"],
	);
});

test("a fine category is not announced", async () => {
	const { deps, sent } = fakes({
		fine: async () => new Set(["fast_food"]),
	});
	await patternTick(NOW, deps);
	assert.deepEqual(sent, [["a", "p2", "2026-12-08"]]);
});

test("quiet hours: not even the users are read", async () => {
	const { deps } = fakes({
		users: async () => assert.fail("read"),
	});
	for (const time of ["07:59", "22:00"])
		assert.deepEqual(
			await patternTick(new Date(`2026-12-08T${time}:00+01:00`), deps),
			[],
		);
});

test("one user's error does not stop the others", async () => {
	const { deps, sent } = fakes({
		users: async () => ["a", "b"],
		nudgesToday: async (userId) => {
			if (userId === "a") throw new Error("boom");
			return 0;
		},
	});
	await patternTick(NOW, deps);
	assert.deepEqual(
		sent.map((s) => s[0]),
		["b"],
	);
});
