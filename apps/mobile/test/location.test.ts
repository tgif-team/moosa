import assert from "node:assert/strict";
import { test } from "node:test";
import {
	locationCopy,
	locationSwitchNote,
	type PositionSource,
	readPosition,
} from "../lib/location-core.ts";

const here = { lat: 47.486, lng: 19.058 };

function source(over: Partial<PositionSource> = {}) {
	const calls: string[] = [];
	const s: PositionSource = {
		switchOn: async () => {
			calls.push("switch");
			return true;
		},
		permitted: async () => {
			calls.push("permitted");
			return true;
		},
		lastKnown: async () => {
			calls.push("last");
			return null;
		},
		current: async () => {
			calls.push("current");
			return here;
		},
		...over,
	};
	return { s, calls };
}

test("readPosition: switch off gives null and never touches location", async () => {
	const { s, calls } = source({ switchOn: async () => false });
	assert.equal(await readPosition(s), null);
	assert.deepEqual(calls, []);
});

test("readPosition: permission denied gives null", async () => {
	const { s, calls } = source({ permitted: async () => false });
	assert.equal(await readPosition(s), null);
	assert.ok(!calls.includes("current"));
});

test("readPosition: an error anywhere gives null, never a throw", async () => {
	for (const key of ["switchOn", "permitted", "lastKnown", "current"]) {
		const { s } = source({
			[key]: async () => {
				throw new Error("boom");
			},
		});
		assert.equal(await readPosition(s), null, key);
	}
});

test("readPosition: no fix within the timeout gives null", async () => {
	const { s } = source({ current: () => new Promise(() => {}) });
	assert.equal(await readPosition(s, 20), null);
});

test("readPosition: granted gives the position, last known first", async () => {
	const { s } = source();
	assert.deepEqual(await readPosition(s), here);
	const last = { lat: 47.49, lng: 19.06 };
	const second = source({ lastKnown: async () => last });
	assert.deepEqual(await readPosition(second.s), last);
	assert.ok(!second.calls.includes("current"));
});

test("readPosition: a broken fix gives null", async () => {
	const { s } = source({ current: async () => ({ lat: Number.NaN, lng: 0 }) });
	assert.equal(await readPosition(s), null);
});

test("location wording follows the voice rules", () => {
	const all = [
		...Object.values(locationCopy),
		locationSwitchNote(true),
		locationSwitchNote(false),
	].join(" ");
	assert.doesNotMatch(all, /[·●]|should/i);
});
