// Purchase context (#65, #146): the default window is today and yesterday,
// chat's is seven days back. Pure: no database.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
	CHAT_CONTEXT_WINDOW_DAYS,
	contextOpen,
} from "../src/lib/purchase-context/rules";

const now = new Date("2026-12-06T10:00:00+01:00");
const at = (d: string, t = "12:00") => new Date(`${d}T${t}:00+01:00`);

test("the default window is today and yesterday; chat's is seven days", () => {
	assert.equal(contextOpen(at("2026-12-05"), now), true);
	assert.equal(contextOpen(at("2026-12-04"), now), false);
	assert.equal(
		contextOpen(at("2026-11-30"), now, CHAT_CONTEXT_WINDOW_DAYS),
		true,
	);
	assert.equal(
		contextOpen(at("2026-11-29"), now, CHAT_CONTEXT_WINDOW_DAYS),
		false,
	);
	assert.equal(
		contextOpen(at("2026-12-07"), now, CHAT_CONTEXT_WINDOW_DAYS),
		false,
	);
	assert.equal(contextOpen(at("2026-12-06", "00:30"), now), true);
});
