import assert from "node:assert/strict";
import { test } from "node:test";
import {
	campusNote,
	fromCampus,
	mapsUrl,
	walkLabel,
} from "../lib/options-core.ts";

test("mapsUrl: searches the place name in Budapest", () => {
	assert.equal(
		mapsUrl("Bagel & Co", "ios"),
		"https://maps.apple.com/?q=Bagel%20%26%20Co%2C%20Budapest",
	);
	assert.equal(
		mapsUrl("Menza", "android"),
		"https://www.google.com/maps/search/?api=1&query=Menza%2C%20Budapest",
	);
});

test("fromCampus: without a position, or when the server fell back", () => {
	const near = { line: "Menza has soup, around 3 minutes' walk away." };
	const campus = {
		line: "Menza near campus has soup, around 3 minutes' walk from campus.",
	};
	assert.equal(fromCampus([near], true), false);
	assert.equal(fromCampus([near], false), true);
	assert.equal(fromCampus([campus], true), true);
	assert.equal(fromCampus([], true), false);
});

test("walkLabel: says from campus when measured from there", () => {
	assert.equal(walkLabel(4, false), "4 min walk");
	assert.equal(walkLabel(4, true), "4 min walk from campus");
});

test("campusNote: only for campus places, and says why", () => {
	assert.equal(campusNote(false, true, true), null);
	assert.match(campusNote(true, false, false) ?? "", /location is off.*campus/);
	assert.match(campusNote(true, false, true) ?? "", /couldn't get.*campus/);
	assert.match(campusNote(true, true, true) ?? "", /near you.*near campus/);
});
