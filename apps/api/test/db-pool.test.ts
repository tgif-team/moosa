// A dropped Postgres connection must not exit the process (#187).
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { test } from "node:test";

process.env.DATABASE_URL ??=
	"postgres://postgres:postgres@localhost:5433/moosa";
const { db } = await import("@moosa/db");
const pool = db.$client as unknown as EventEmitter;

test("a lost connection is logged, idle or in use, and never thrown", (t) => {
	const warn = t.mock.method(console, "warn", () => {});
	assert.doesNotThrow(() => pool.emit("error", new Error("terminated")));
	assert.deepEqual(warn.mock.calls[0]?.arguments, [
		"[db] connection lost: terminated",
	]);
	// A checked-out client has no listener from the pool.
	const client = new EventEmitter();
	pool.emit("connect", client);
	assert.doesNotThrow(() => client.emit("error", new Error("terminated")));
});
