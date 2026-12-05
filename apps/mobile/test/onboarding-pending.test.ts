import assert from "node:assert/strict";
import { test } from "node:test";
import { GOAL_CHIPS } from "../lib/onboarding/goals.ts";
import {
	goalStart,
	MAX_PENDING_BYTES,
	MAX_PENDING_TEXT,
	normalizePending,
	parsePending,
	REGISTER_FROM_GOAL,
	registerCopy,
	serializePending,
	shouldClearPending,
} from "../lib/onboarding/pending.ts";

const [a, b] = GOAL_CHIPS;
const emptyDraft = { goalChips: [], goalText: "", goalCards: [] };
const card = {
	type: "swap" as const,
	originalWords: "less delivery",
	situation: "after work",
	avoid: "delivery",
	prefer: "cooking",
};

test("pending words round-trip through storage", () => {
	const json = serializePending({ chips: [a], text: "less delivery" });
	assert.deepEqual(parsePending(json), {
		chips: [a],
		text: "less delivery",
	});
});

test("nothing to keep serializes to null, so the key is deleted", () => {
	assert.equal(serializePending({ chips: [], text: "   " }), null);
	assert.equal(serializePending(null), null);
});

test("unknown chips are dropped and only the first known one is kept", () => {
	assert.deepEqual(normalizePending({ chips: ["hack", b, a, b], text: "" }), {
		chips: [b],
		text: "",
	});
});

test("unreadable or odd values count as none", () => {
	assert.equal(parsePending(null), null);
	assert.equal(parsePending(""), null);
	assert.equal(parsePending("{not json"), null);
	assert.equal(parsePending("42"), null);
	assert.equal(parsePending('{"chips":"x","text":7}'), null);
});

test("text is capped, and multi-byte text fits the byte budget", () => {
	const long = normalizePending({ chips: [], text: "x".repeat(5000) });
	assert.equal(long?.text.length, MAX_PENDING_TEXT);
	const json = serializePending({
		chips: [a],
		text: "🙂".repeat(1000),
	});
	assert.ok(json);
	assert.ok(new TextEncoder().encode(json).length <= MAX_PENDING_BYTES);
	assert.ok((parsePending(json)?.text.length ?? 0) > 0);
	const ascii = serializePending({ chips: [a], text: "y".repeat(1000) });
	assert.equal(parsePending(ascii)?.text.length, 1000);
});

test("pending words pre-fill the goal step and start the draft", () => {
	const start = goalStart(emptyDraft, { chips: [a], text: "more calm" });
	assert.deepEqual(start, { chips: [a], text: "more calm", autoDraft: true });
});

test("an old chip that no longer exists is dropped on load", () => {
	const kept = normalizePending({ chips: ["Something else", a], text: "" });
	assert.deepEqual(kept?.chips, [a]);
	assert.equal(normalizePending({ chips: ["Something else"], text: "" }), null);
	const draft = {
		goalChips: ["Pay something off"],
		goalText: "x",
		goalCards: [],
	};
	assert.deepEqual(goalStart(draft, null).chips, []);
});

test("without pending words the goal step opens as before", () => {
	assert.deepEqual(goalStart(emptyDraft, null), {
		chips: [],
		text: "",
		autoDraft: false,
	});
});

test("cards already on the server win over pending words", () => {
	const draft = { goalChips: [b], goalText: "old", goalCards: [card] };
	assert.deepEqual(goalStart(draft, { chips: [a], text: "new" }), {
		chips: [b],
		text: "old",
		autoDraft: false,
	});
});

test("pending words are cleared once an account has goals or drafted cards", () => {
	assert.equal(
		shouldClearPending({ hasGoals: false, hasServerCards: false }),
		false,
	);
	assert.equal(
		shouldClearPending({ hasGoals: true, hasServerCards: false }),
		true,
	);
	assert.equal(
		shouldClearPending({ hasGoals: false, hasServerCards: true }),
		true,
	);
});

test("sign-up is framed as saving the goal only from the goal words", () => {
	assert.equal(registerCopy(REGISTER_FROM_GOAL).title, "Save your goal");
	assert.equal(registerCopy(undefined).title, "Create your account");
	assert.equal(registerCopy(["goal", "x"]).title, "Create your account");
	for (const c of [registerCopy("goal"), registerCopy(undefined)]) {
		assert.ok(!/should|·/.test(c.title + c.subtitle));
	}
});
