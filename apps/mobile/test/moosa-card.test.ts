import assert from "node:assert/strict";
import { test } from "node:test";
import type { MoosaMessage } from "@moosa/shared";
import { moosaCardStep, NEW_CARD } from "../lib/moosa-card";

const msg = (id: string): MoosaMessage => ({
	v: 1,
	id,
	kind: "nudge",
	body: "x",
	goalWords: null,
	evidence: null,
	createdAt: "2026-12-05T10:00:00.000Z",
});
const s = (id: string, live = false) => ({ message: msg(id), live });

test("the first message shows", () => {
	const st = moosaCardStep(NEW_CARD, { type: "latest", latest: s("m1") });
	assert.equal(st.shown?.message.id, "m1");
	assert.equal(st.open, true);
});

test("a newer message closes the shown card first", () => {
	const one = moosaCardStep(NEW_CARD, { type: "latest", latest: s("m1") });
	const two = moosaCardStep(one, { type: "latest", latest: s("m2", true) });
	assert.equal(two.shown?.message.id, "m1");
	assert.equal(two.open, false);
});

test("latest while leaving is ignored, closed takes the newest", () => {
	const leaving = moosaCardStep(
		moosaCardStep(NEW_CARD, { type: "latest", latest: s("m1") }),
		{ type: "latest", latest: s("m2", true) },
	);
	assert.equal(
		moosaCardStep(leaving, { type: "latest", latest: s("m3", true) }),
		leaving,
	);
	const next = moosaCardStep(leaving, {
		type: "closed",
		latest: s("m3", true),
	});
	assert.equal(next.shown?.message.id, "m3");
	assert.equal(next.shown?.live, true);
	assert.equal(next.open, true);
});

test("dismissed id never returns", () => {
	const shown = moosaCardStep(NEW_CARD, { type: "latest", latest: s("m1") });
	const gone = moosaCardStep(moosaCardStep(shown, { type: "dismiss" }), {
		type: "closed",
		latest: s("m1"),
	});
	assert.equal(gone.shown, null);
	assert.equal(
		moosaCardStep(gone, { type: "latest", latest: s("m1") }).shown,
		null,
	);
});

test("same id changes nothing", () => {
	const shown = moosaCardStep(NEW_CARD, { type: "latest", latest: s("m1") });
	assert.equal(
		moosaCardStep(shown, { type: "latest", latest: s("m1") }),
		shown,
	);
});

test("a cleared inbox closes the card", () => {
	const shown = moosaCardStep(NEW_CARD, { type: "latest", latest: s("m1") });
	const closing = moosaCardStep(shown, { type: "latest", latest: null });
	assert.equal(closing.open, false);
	assert.equal(
		moosaCardStep(closing, { type: "closed", latest: null }).shown,
		null,
	);
});
