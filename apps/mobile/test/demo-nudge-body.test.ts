import assert from "node:assert/strict";
import { test } from "node:test";
import { demoNudgeBody } from "../lib/demo-nudge-body";

test("the demo button forces the Tuesday nudge (#114)", () => {
	assert.deepEqual(demoNudgeBody(null), { moment: "tuesday", force: true });
	const position = { lat: 47.48, lng: 19.06 };
	assert.deepEqual(demoNudgeBody(position), {
		moment: "tuesday",
		force: true,
		position,
	});
});
