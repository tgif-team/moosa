import assert from "node:assert/strict";
import { test } from "node:test";
import { leave, type SignOutSteps } from "../lib/sign-out-core.ts";

function steps(over: Partial<SignOutSteps> = {}) {
	const calls: string[] = [];
	const s: SignOutSteps = {
		readToken: async () => "ExpoPushToken[x]",
		deleteToken: async (token) => {
			calls.push(`delete ${token}`);
		},
		signOut: async () => {
			calls.push("sign out");
		},
		...over,
	};
	return { s, calls };
}

test("leave: drops the token, then signs out", async () => {
	const { s, calls } = steps();
	await leave(s);
	assert.deepEqual(calls, ["delete ExpoPushToken[x]", "sign out"]);
});

test("leave: no token means just signing out", async () => {
	const { s, calls } = steps({ readToken: async () => null });
	await leave(s);
	assert.deepEqual(calls, ["sign out"]);
});

test("leave: offline or a storage error still signs out", async () => {
	for (const key of ["readToken", "deleteToken"] as const) {
		const { s, calls } = steps({
			[key]: async () => {
				throw new Error("offline");
			},
		});
		await leave(s);
		assert.deepEqual(calls, ["sign out"]);
	}
});

test("leave: a server that never answers is given up on and aborted", async () => {
	let signal: AbortSignal | undefined;
	const { s, calls } = steps({
		deleteToken: (_token, given) => {
			signal = given;
			return new Promise(() => {});
		},
	});
	await leave(s, 10);
	assert.equal(signal?.aborted, true);
	assert.deepEqual(calls, ["sign out"]);
});

test("leave: a failing sign-out does not throw", async () => {
	const { s } = steps({
		signOut: async () => {
			throw new Error("offline");
		},
	});
	await leave(s);
});
