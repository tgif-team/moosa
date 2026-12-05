import assert from "node:assert/strict";
import { test } from "node:test";
import {
	barParts,
	fewerDigits,
	rollText,
	unfoldFrame,
} from "../lib/motion-math.ts";

test("barParts: a plain fill is the value's share of the track", () => {
	assert.deepEqual(barParts(200, 0.5, 0, false), {
		fill: 100,
		lead: 0,
		leadGap: 0,
		rest: 0,
		restGap: 0,
	});
	assert.equal(barParts(200, 0, 0, false).fill, 0);
	assert.equal(barParts(200, 1, 0, false).fill, 200);
});

test("barParts: a value outside 0..1 or not a number is clamped", () => {
	assert.equal(barParts(200, 1.4, 0, false).fill, 200);
	assert.equal(barParts(200, -0.2, 0, false).fill, 0);
	assert.equal(barParts(200, Number.NaN, 0, false).fill, 0);
	assert.equal(barParts(200, 0.5, Number.NaN, false).lead, 0);
});

test("barParts: an ink lead stops at its share, with a hairline after it", () => {
	const p = barParts(200, 0.5, 0.25, false);
	assert.equal(p.lead, 50);
	assert.equal(p.leadGap, 2);
});

test("barParts: the lead leaves a sliver of gradient showing", () => {
	// Lead 49% of a 50% fill would leave 2pt; it is held back to leave 4.
	const p = barParts(200, 0.5, 0.49, false);
	assert.equal(p.lead, 96);
	assert.equal(p.leadGap, 2);
});

test("barParts: a lead as long as the fill is all ink, with no hairline", () => {
	const p = barParts(200, 0.5, 0.5, false);
	assert.equal(p.lead, 100);
	assert.equal(p.leadGap, 0);
	assert.equal(barParts(200, 0.3, 0.8, false).lead, 60);
});

test("barParts: a lead too thin to show is not drawn", () => {
	const p = barParts(200, 0.5, 0.01, false);
	assert.equal(p.lead, 0);
	assert.equal(p.leadGap, 0);
});

test("barParts: rest fills the other side, parted from the fill", () => {
	const p = barParts(200, 0.25, 0, true);
	assert.equal(p.rest, 150);
	assert.equal(p.restGap, 2);
});

test("barParts: rest with no fill has no hairline, and a sliver is dropped", () => {
	const empty = barParts(200, 0, 0, true);
	assert.equal(empty.rest, 200);
	assert.equal(empty.restGap, 0);
	const full = barParts(200, 0.99, 0, true);
	assert.equal(full.rest, 0);
	assert.equal(full.restGap, 0);
});

test("barParts: before the track is measured nothing is drawn", () => {
	assert.deepEqual(barParts(0, 0.7, 0.3, true), {
		fill: 0,
		lead: 0,
		leadGap: 0,
		rest: 0,
		restGap: 0,
	});
});

test("barParts: every step of a move keeps the parts inside the track", () => {
	for (let i = 0; i <= 100; i++) {
		const v = i / 100;
		const p = barParts(311, v, 0.4, true);
		assert.ok(p.lead <= p.fill, `lead past the fill at ${v}`);
		assert.ok(p.fill + p.rest <= 311 + 1e-9, `parts past the track at ${v}`);
		if (p.lead > 0 && p.leadGap > 0)
			assert.ok(p.fill - p.lead >= 4, `gradient squeezed at ${v}`);
	}
});

test("rollText rounds to the whole number on show", () => {
	assert.equal(rollText(0), "0");
	assert.equal(rollText(71.4), "71");
	assert.equal(rollText(71.5), "72");
	assert.equal(rollText(100), "100");
	assert.equal(rollText(-0.4), "0");
	assert.equal(rollText(-3.6), "-4");
});

test("fewerDigits is true only when the number gets shorter", () => {
	assert.equal(fewerDigits(100, 96), true);
	assert.equal(fewerDigits(10, 9), true);
	assert.equal(fewerDigits(96, 100), false);
	assert.equal(fewerDigits(68, 72), false);
	assert.equal(fewerDigits(72, 72), false);
});

test("unfoldFrame opens height, gap and rise together", () => {
	assert.deepEqual(unfoldFrame(0, 100, 6, 8, false), {
		opacity: 0,
		height: 0,
		marginBottom: -6,
		translateY: 8,
	});
	assert.deepEqual(unfoldFrame(0.5, 100, 6, 8, false), {
		opacity: 0.5,
		height: 50,
		marginBottom: -3,
		translateY: 4,
	});
	assert.deepEqual(unfoldFrame(1, 100, 6, 8, false), {
		opacity: 1,
		height: 100,
		marginBottom: 0,
		translateY: 0,
	});
});

test("unfoldFrame with Reduce Motion only fades", () => {
	assert.deepEqual(unfoldFrame(0.5, 100, 6, 8, true), {
		opacity: 0.5,
		height: 100,
		marginBottom: 0,
		translateY: 0,
	});
});

test("unfoldFrame clamps at", () => {
	assert.deepEqual(unfoldFrame(1.2, 100, 6, 0, false), {
		opacity: 1,
		height: 100,
		marginBottom: 0,
		translateY: 0,
	});
});
