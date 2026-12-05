import assert from "node:assert/strict";
import { test } from "node:test";
import {
	demoNudgeSchema,
	moosaMessageSchema,
	pushTokenSchema,
} from "../src/index";

test("a Moosa message parses", () => {
	const m = {
		v: 1,
		id: "00000000-0000-4000-8000-000000000001",
		kind: "nudge",
		body: "Hi",
		goalWords: null,
		evidence: "4 of your last 5 long Tuesdays",
		createdAt: "2026-12-01T16:15:00.000Z",
	};
	assert.equal(moosaMessageSchema.safeParse(m).success, true);
});

test("a DM notification is not a Moosa message", () => {
	assert.equal(
		moosaMessageSchema.safeParse({ roomId: "r", senderId: "u", seq: 3 })
			.success,
		false,
	);
});

test("push token format", () => {
	assert.equal(
		pushTokenSchema.safeParse({ token: "ExponentPushToken[abc]" }).success,
		true,
	);
	assert.equal(pushTokenSchema.safeParse({ token: "abc" }).success, false);
});

test("demo nudge accepts an offset datetime", () => {
	assert.equal(
		demoNudgeSchema.safeParse({ at: "2026-12-01T17:15:00+01:00" }).success,
		true,
	);
});
