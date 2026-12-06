import assert from "node:assert/strict";
import { test } from "node:test";
import {
	notificationRoute,
	showsInForeground,
	takeTap,
} from "../lib/notification-route.ts";

const purchase = { type: "purchase", transactionId: "tx-1" };
const pattern = {
	type: "pattern",
	messageId: "msg-1",
	patternId: "pat-1",
	category: "fast_food",
};
const nudge = { type: "nudge", messageId: "msg-2", category: "food" };
const gym = { type: "gym-week", week: "2026-11-30" };

// The ids must be what the shared schema takes, or every route is null.
const uuid = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
const ids = (data: object) => ({
	...data,
	...("transactionId" in data ? { transactionId: uuid(1) } : {}),
	...("messageId" in data ? { messageId: uuid(2) } : {}),
	...("patternId" in data ? { patternId: uuid(3) } : {}),
});

test("notificationRoute: each push type has its screen", () => {
	assert.deepEqual(notificationRoute(ids(purchase)), {
		pathname: "/transaction/[id]",
		params: { id: uuid(1) },
	});
	assert.deepEqual(notificationRoute(ids(pattern)), {
		pathname: "/options",
		params: { category: "fast_food", messageId: uuid(2) },
	});
	assert.deepEqual(notificationRoute(ids(nudge)), {
		pathname: "/options",
		params: { category: "food", messageId: uuid(2) },
	});
	assert.equal(notificationRoute(ids({ ...nudge, category: null })), "/moosa");
	assert.deepEqual(notificationRoute(gym), {
		pathname: "/gym-week",
		params: { week: "2026-11-30" },
	});
});

test("notificationRoute: anything else is null", () => {
	for (const data of [
		null,
		undefined,
		"purchase",
		{},
		{ id: uuid(1) },
		{ type: "other" },
		{ type: "purchase" },
		{ type: "gym-week" },
		ids({ ...pattern, category: "" }),
		{ type: "nudge", messageId: uuid(2) },
	])
		assert.equal(notificationRoute(data), null, JSON.stringify(data));
});

test("showsInForeground: banners for purchase and gym week only", () => {
	assert.equal(showsInForeground(ids(purchase)), true);
	assert.equal(showsInForeground(gym), true);
	assert.equal(showsInForeground(ids(pattern)), false);
	assert.equal(showsInForeground(ids(nudge)), false);
	assert.equal(showsInForeground({ type: "other" }), false);
});

test("takeTap: one tap opens once, the next tap still opens", () => {
	const seen = new Set<string>();
	assert.notEqual(takeTap(seen, "a:1", gym), null);
	assert.equal(takeTap(seen, "a:1", gym), null);
	assert.notEqual(takeTap(seen, "a:2", gym), null);
});
