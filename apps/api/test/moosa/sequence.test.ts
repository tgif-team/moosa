import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	applySequence,
	type Candidate,
	inQuietHours,
} from "../../src/lib/moosa/sequence";

/** Budapest wall time in December (UTC+1). */
const at = (day: number, time: string) =>
	new Date(`2026-12-${String(day).padStart(2, "0")}T${time}:00+01:00`);

const nudge = (id: string, day: number, time: string): Candidate => ({
	id,
	kind: "nudge",
	fireAt: at(day, time),
});
const evening = (id: string, day: number, time = "21:00"): Candidate => ({
	id,
	kind: "evening",
	fireAt: at(day, time),
});
const ids = (list: Candidate[]) => list.map((c) => c.id);

describe("quiet hours", () => {
	it("keeps 21:59 and 08:00, drops 22:00 and 07:59", () => {
		assert.equal(inQuietHours(at(8, "21:59")), false);
		assert.equal(inQuietHours(at(8, "22:00")), true);
		assert.equal(inQuietHours(at(8, "07:59")), true);
		assert.equal(inQuietHours(at(8, "08:00")), false);
	});

	it("applySequence drops candidates in quiet hours", () => {
		const out = applySequence([
			nudge("a", 8, "21:59"),
			nudge("b", 9, "22:00"),
			nudge("c", 10, "07:59"),
			nudge("d", 11, "08:00"),
		]);
		assert.deepEqual(ids(out), ["a", "d"]);
	});
});

describe("daily caps", () => {
	it("keeps at most 2 nudges per local day", () => {
		const out = applySequence([
			nudge("a", 8, "09:00"),
			nudge("b", 8, "13:00"),
			nudge("c", 8, "17:00"),
		]);
		assert.deepEqual(ids(out), ["a", "b"]);
	});

	it("counts days in local time, not UTC", () => {
		// 00:30 local on the 9th is still the 8th in UTC; it is its own day locally.
		const out = applySequence([
			nudge("a", 8, "09:00"),
			nudge("b", 8, "13:00"),
			nudge("c", 9, "08:30"),
		]);
		assert.deepEqual(ids(out), ["a", "b", "c"]);
	});

	it("keeps at most 1 evening line per day", () => {
		const out = applySequence([
			evening("e1", 8, "20:00"),
			evening("e2", 8, "21:00"),
		]);
		assert.deepEqual(ids(out), ["e1"]);
	});

	it("allows the evening line on top of 2 nudges when the gap holds", () => {
		const out = applySequence([
			nudge("a", 8, "09:00"),
			nudge("b", 8, "13:00"),
			evening("e", 8, "21:00"),
		]);
		assert.deepEqual(ids(out), ["a", "b", "e"]);
	});
});

describe("minimum gap", () => {
	it("drops a second item 2:59 after the first", () => {
		const out = applySequence([nudge("a", 8, "10:00"), nudge("b", 8, "12:59")]);
		assert.deepEqual(ids(out), ["a"]);
	});

	it("keeps a second item exactly 3:00 after the first", () => {
		const out = applySequence([nudge("a", 8, "10:00"), nudge("b", 8, "13:00")]);
		assert.deepEqual(ids(out), ["a", "b"]);
	});

	it("applies across a nudge and an evening line", () => {
		const out = applySequence([nudge("a", 8, "18:30"), evening("e", 8)]);
		assert.deepEqual(ids(out), ["a"]);
	});
});

describe("sent items", () => {
	it("count toward the daily cap and are not returned", () => {
		const sent = [nudge("s1", 8, "09:00"), nudge("s2", 8, "12:00")];
		const out = applySequence([nudge("c", 8, "16:00")], sent);
		assert.deepEqual(ids(out), []);
	});

	it("count toward the cap only for their own day", () => {
		const sent = [nudge("s1", 8, "09:00"), nudge("s2", 8, "12:00")];
		const out = applySequence([nudge("c", 9, "09:00")], sent);
		assert.deepEqual(ids(out), ["c"]);
	});

	it("count toward the gap", () => {
		const sent = [nudge("s1", 8, "10:00")];
		assert.deepEqual(ids(applySequence([nudge("c", 8, "12:59")], sent)), []);
		assert.deepEqual(ids(applySequence([nudge("c", 8, "13:00")], sent)), ["c"]);
	});

	it("an evening line sent today blocks a second one", () => {
		const out = applySequence([evening("e2", 8, "21:30")], [evening("e1", 8)]);
		assert.deepEqual(ids(out), []);
	});
});

describe("evening yields to nudges", () => {
	it("drops the evening line when a nudge is within 3 h, even if later in the list", () => {
		const out = applySequence([
			evening("e", 8, "21:00"),
			nudge("n", 8, "19:00"),
		]);
		assert.deepEqual(ids(out), ["n"]);
	});

	it("an evening line never pushes out a nudge that clashes with it", () => {
		const out = applySequence([
			evening("e", 8, "20:00"),
			nudge("n", 8, "21:30"),
		]);
		assert.deepEqual(ids(out), ["n"]);
	});
});

describe("order", () => {
	it("returns the kept items sorted by time", () => {
		const out = applySequence([
			nudge("late", 9, "16:00"),
			nudge("early", 8, "09:00"),
			evening("e", 8),
			nudge("mid", 8, "13:00"),
		]);
		assert.deepEqual(ids(out), ["early", "mid", "e", "late"]);
	});

	it("earlier candidate wins a clash", () => {
		const out = applySequence([nudge("b", 8, "11:00"), nudge("a", 8, "10:00")]);
		assert.deepEqual(ids(out), ["a"]);
	});
});
