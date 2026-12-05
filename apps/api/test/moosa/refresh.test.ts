import assert from "node:assert/strict";
import { test } from "node:test";
import { inboxRefreshSchema } from "@moosa/shared";
import { REFRESH_CONTENT, refreshLater } from "../../src/lib/moosa/refresh";

test("refreshLater delivers the refresh marker to the user", () => {
	assert.equal(REFRESH_CONTENT, '{"type":"refresh"}');
	inboxRefreshSchema.parse(JSON.parse(REFRESH_CONTENT));
	const calls: string[] = [];
	refreshLater("u1", async (id) => {
		calls.push(id);
	});
	assert.deepEqual(calls, ["u1"]);
});

test("refreshLater returns before delivery settles", () => {
	const out = refreshLater("u1", () => new Promise(() => {}));
	assert.equal(out, undefined);
});

test("refreshLater swallows a throwing or rejecting deliver", async () => {
	const seen: unknown[] = [];
	const onRejection = (e: unknown) => seen.push(e);
	process.on("unhandledRejection", onRejection);
	try {
		refreshLater("u1", () => {
			throw new Error("sync");
		});
		refreshLater("u1", () => Promise.reject(new Error("async")));
		await new Promise((r) => setImmediate(r));
		await new Promise((r) => setImmediate(r));
		assert.deepEqual(seen, []);
	} finally {
		process.off("unhandledRejection", onRejection);
	}
});
