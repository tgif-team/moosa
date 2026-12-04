import assert from "node:assert/strict";
import { test } from "node:test";
import {
	detectExceptionDays,
	exceptionKind,
} from "../../src/lib/review/exceptions";

const TZ = "Europe/Budapest";
const ev = (title: string, startsAt: string, endsAt = startsAt) => ({
	title,
	startsAt: new Date(startsAt),
	endsAt: new Date(endsAt),
});

test("English and Hungarian titles, whole words or Hungarian stems", () => {
	assert.equal(exceptionKind("Anna's birthday dinner"), "birthday");
	assert.equal(exceptionKind("Anna szülinapi bulija"), "birthday");
	assert.equal(exceptionKind("Házibuli Petinél"), "party");
	assert.equal(exceptionKind("Office party"), "party");
	assert.equal(exceptionKind("Utazás Bécsbe"), "trip");
	assert.equal(exceptionKind("Trip to Vienna"), "trip");
	assert.equal(exceptionKind("Sziget Fesztivál"), "concert");
	assert.equal(exceptionKind("Koncert: Quimby"), "concert");
	assert.equal(exceptionKind("Esküvő – Kata & Bence"), "wedding");
	assert.equal(exceptionKind("Christmas holiday"), "trip");
	assert.equal(exceptionKind("Partial Differential Equations"), null);
	assert.equal(exceptionKind("Moodle: assignment due"), null);
	assert.equal(exceptionKind("Statistics"), null);
});

test("labels are the kind, never the title; one per day", () => {
	const days = detectExceptionDays(
		[
			ev("Kata's secret birthday at Szimpla", "2026-11-21T18:00:00Z"),
			ev("Concert after", "2026-11-21T20:00:00Z"),
			ev("Finance", "2026-11-22T09:00:00Z"),
		],
		TZ,
	);
	assert.deepEqual(days, [{ date: "2026-11-21", label: "birthday" }]);
});

test("multi-day events mark each local day; midnight end does not spill", () => {
	const days = detectExceptionDays(
		// Budapest: 12 Dec 00:00 to 15 Dec 00:00 (CET, UTC+1).
		[ev("Ski trip", "2026-12-11T23:00:00Z", "2026-12-14T23:00:00Z")],
		TZ,
	);
	assert.deepEqual(
		days.map((d) => d.date),
		["2026-12-12", "2026-12-13", "2026-12-14"],
	);
});

test("local day uses Budapest time across midnight", () => {
	// 23:30 UTC on 20 Nov is 00:30 on 21 Nov in Budapest.
	const days = detectExceptionDays(
		[ev("Birthday", "2026-11-20T23:30:00Z", "2026-11-21T02:00:00Z")],
		TZ,
	);
	assert.deepEqual(days, [{ date: "2026-11-21", label: "birthday" }]);
});
