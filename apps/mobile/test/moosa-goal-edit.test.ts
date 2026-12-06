import assert from "node:assert/strict";
import { test } from "node:test";
import type { CreateGoal } from "@moosa/shared";
import {
	draftGoal,
	editToSend,
	forEditing,
	fromEditing,
	sentGoal,
} from "../lib/moosa-goal-edit.ts";

const TODAY = "2026-12-06";
const limit: CreateGoal = {
	type: "limit",
	originalWords: "spend less on takeaway",
	subject: "fast_food",
	cap: { amount: "10000", currency: "HUF" },
	period: "week",
};
const swap: CreateGoal = {
	type: "swap",
	originalWords: "cook on gym days",
	situation: "on gym days",
	avoid: "fast_food",
	prefer: "groceries",
};
const proposal = (seq: number, action: unknown) => ({
	seq,
	senderId: "moosa",
	content: JSON.stringify({
		type: "proposal",
		asked: 3,
		body: "Add this goal?",
		title: "x",
		detail: null,
		confirm: "Add it",
		action,
	}),
});
const confirm = (seq: number, of: number, goal?: unknown) => ({
	seq,
	senderId: "u1",
	content: JSON.stringify(
		goal === undefined
			? { type: "confirm", seq: of }
			: { type: "confirm", seq: of, goal },
	),
});

test("a goal card's draft is found by its seq; other cards have none", () => {
	const messages = [
		proposal(4, { type: "goal_add", goal: limit }),
		proposal(5, {
			type: "goal_update",
			goalId: "66666666-6666-4666-8666-666666666666",
			goal: swap,
		}),
		proposal(6, {
			type: "goal_remove",
			goalId: "66666666-6666-4666-8666-666666666666",
		}),
		{ ...proposal(7, { type: "goal_add", goal: limit }), senderId: "u1" },
	];
	assert.deepEqual(draftGoal(messages, 4), limit);
	assert.deepEqual(draftGoal(messages, 5), swap);
	assert.equal(draftGoal(messages, 6), null);
	assert.equal(draftGoal(messages, 7), null);
	assert.equal(draftGoal(messages, 99), null);
});

test("an undo card offers no goal draft to edit", () => {
	const undo = (seq: number, action: unknown) => {
		const m = proposal(seq, action);
		return {
			...m,
			content: JSON.stringify({ ...JSON.parse(m.content), undoes: 0 }),
		};
	};
	const update = {
		type: "goal_update",
		goalId: "66666666-6666-4666-8666-666666666666",
		goal: swap,
	};
	const messages = [
		undo(4, { type: "goal_add", goal: limit }),
		undo(5, update),
		proposal(6, update),
	];
	assert.equal(draftGoal(messages, 4), null);
	assert.equal(draftGoal(messages, 5), null);
	assert.deepEqual(draftGoal(messages, 6), swap);
});

test("the last confirm of a card says which edit was sent", () => {
	const edited = { ...limit, cap: { amount: "6000", currency: "HUF" } };
	assert.deepEqual(sentGoal([confirm(9, 4, edited)], 4, "u1"), edited);
	assert.equal(
		sentGoal([confirm(9, 4, edited), confirm(10, 4)], 4, "u1"),
		null,
	);
	assert.deepEqual(
		sentGoal([confirm(10, 4, edited), confirm(9, 4)], 4, "u1"),
		edited,
	);
	assert.equal(sentGoal([confirm(9, 5, edited)], 4, "u1"), null);
	assert.equal(sentGoal([confirm(9, 4, edited)], 4, "u2"), null);
	assert.equal(sentGoal([confirm(9, 4, edited)], 4, undefined), null);
	assert.equal(sentGoal([confirm(9, 4, { type: "x" })], 4, "u1"), null);
});

test("the editor shows words, and an untouched field keeps its category key", () => {
	const shown = forEditing(swap);
	assert.equal(shown.type === "swap" && shown.avoid, "fast food");
	const limitWords = forEditing(limit);
	assert.equal(limitWords.type === "limit" && limitWords.subject, "fast food");
	assert.deepEqual(fromEditing(shown, swap), swap);
	const changed = { ...shown, prefer: " a proper lunch " } as CreateGoal;
	assert.deepEqual(fromEditing(changed, swap), {
		...swap,
		prefer: "a proper lunch",
	});
	const limitShown = forEditing(limit);
	assert.deepEqual(fromEditing(limitShown, limit), limit);
});

test("saving the editor: errors inline, the draft unchanged is a plain confirm", () => {
	assert.deepEqual(editToSend(forEditing(limit), limit, TODAY), {
		goal: undefined,
	});
	const cheaper = {
		...forEditing(limit),
		cap: { amount: "6000", currency: "HUF" },
	} as CreateGoal;
	assert.deepEqual(editToSend(cheaper, limit, TODAY), {
		goal: { ...limit, cap: { amount: "6000", currency: "HUF" } },
	});
	const empty = {
		...forEditing(limit),
		subject: " ",
		originalWords: "",
	} as CreateGoal;
	assert.deepEqual(editToSend(empty, limit, TODAY), {
		errors: {
			originalWords: "Give this goal a short title.",
			subject: "What is the limit for?",
		},
	});
	const saving: CreateGoal = {
		type: "save_toward",
		originalWords: "a trip",
		target: { amount: "200000", currency: "HUF" },
		by: TODAY,
	};
	assert.deepEqual(editToSend(saving, saving, TODAY), {
		errors: { by: "Pick a date in the future." },
	});
});
