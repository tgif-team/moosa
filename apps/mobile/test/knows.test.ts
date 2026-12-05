import assert from "node:assert/strict";
import { test } from "node:test";
import type { KnowsLine } from "@moosa/shared";
import { KNOWS_LINKS, knowsDetail, knowsSections } from "../lib/knows";

const line = (kind: KnowsLine["kind"], id: string): KnowsLine => ({
	id,
	kind,
	text: "t",
	evidence: null,
	source: "s",
	effect: null,
	remove: null,
	link: null,
});

test("lines are grouped under four headings, empty ones left out", () => {
	const res = {
		asking: [],
		lines: [
			line("habit", "h"),
			line("pattern", "p"),
			line("answers", "a"),
			line("usual", "u"),
		],
	};
	assert.deepEqual(
		knowsSections(res).map((s) => [s.title, s.lines.map((l) => l.id)]),
		[
			["You confirmed", ["h"]],
			["Your answers", ["p", "a"]],
			["Your usual", ["u"]],
		],
	);
	assert.deepEqual(knowsSections({ asking: [], lines: [] }), []);
});

test("the Settings row counts what is known and what is new", () => {
	const asked = {
		id: "x",
		kind: "weekday" as const,
		text: "t",
		evidence: "e",
		answer: null,
	};
	assert.equal(knowsDetail(undefined), undefined);
	assert.equal(knowsDetail({ lines: [], asking: [] }), "Nothing yet");
	assert.equal(
		knowsDetail({ lines: [line("usual", "u")], asking: [] }),
		"1 thing",
	);
	assert.equal(
		knowsDetail({
			lines: [line("usual", "u"), line("habit", "h")],
			asking: [asked],
		}),
		"2 things, 1 new",
	);
	assert.equal(knowsDetail({ lines: [], asking: [asked] }), "1 new");
});

test("a line's link names the screen it opens", () => {
	assert.deepEqual(KNOWS_LINKS, {
		pauses: { title: "Your pauses", href: "/pauses" },
		patterns: { title: "Open Patterns", href: "/patterns" },
	});
});
