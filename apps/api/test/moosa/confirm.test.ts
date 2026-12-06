import assert from "node:assert/strict";
import { test } from "node:test";
import {
	type Goal,
	MOOSA_PROPOSAL_TTL_MS,
	type MoosaAction,
	type MoosaProposal,
} from "@moosa/shared";
import { ASK_GOALS_FULL, ASK_ONLY_GOAL } from "../../src/lib/moosa/act";
import { stampOf } from "../../src/lib/moosa/actions";
import {
	ACT_FAILED,
	CARD_EXPIRED,
	CARD_GONE,
	CARD_SUPERSEDED,
	confirmAction,
	doAction,
	EDIT_INVALID,
	editedGoal,
	inboxRoute,
	PURCHASE_GONE,
	type Ran,
	runAction,
	UNDO_CHANGED,
	UNDO_DONE,
	UNDO_EXPIRED,
	UNDO_GONE,
	undoAction,
} from "../../src/lib/moosa/confirm";
import { CHAT_CONTEXT_CLOSED_MESSAGE } from "../../src/lib/purchase-context/rules";

const T = "2026-12-05T10:00:00.000Z";
const proposal = (asked = 7): MoosaProposal => ({
	type: "proposal",
	asked,
	body: "Want me to save that?",
	title: "Wolt · 4 890 Ft · yesterday",
	detail: "Planned it",
	confirm: "Save",
	action: {
		type: "purchase_context",
		transactionId: "00000000-0000-4000-8000-000000000001",
		kind: "planned",
		note: null,
	},
});
const card = (seq: number, asked: number) => ({
	seq,
	senderId: "moosa",
	time: T,
	content: JSON.stringify(proposal(asked)),
});
const result = (seq: number, of: number, ok: boolean) => ({
	seq,
	senderId: "moosa",
	time: T,
	content: JSON.stringify({
		type: "result",
		seq: of,
		ok,
		body: "x",
		action: null,
	}),
});

type Over = Partial<Parameters<typeof confirmAction>[2]>;
function deps(over: Over = {}) {
	const sent: string[] = [];
	const refreshed: string[] = [];
	const ran: unknown[] = [];
	const applied: MoosaAction[] = [];
	const run = async (): Promise<Ran> => {
		ran.push(1);
		return { ok: true, body: "Saved." };
	};
	return {
		sent,
		refreshed,
		ran,
		applied,
		deps: {
			messageAt: async () => null,
			messagesAfter: async () => [],
			run,
			apply: async (_u: string, action: MoosaAction) => {
				applied.push(action);
				return { ok: true, body: "Done.", undo: null };
			},
			state: async () => null,
			deliver: async (_u: string, c: string) => {
				sent.push(c);
			},
			refresh: (u: string) => {
				refreshed.push(u);
			},
			now: () => new Date(Date.parse(T) + 60_000),
			...over,
		},
	};
}

test("a tap on Moosa's card runs it once and answers", async () => {
	const d = deps({ messageAt: async () => card(8, 7) });
	const r = await confirmAction("u1", 8, d.deps);
	assert.deepEqual(r, {
		type: "result",
		seq: 8,
		ok: true,
		body: "Saved.",
		action: "purchase_context",
		undo: null,
	});
	assert.equal(d.ran.length, 1);
	assert.deepEqual(d.refreshed, ["u1"]);
	assert.deepEqual(JSON.parse(d.sent[0] ?? ""), r);
});

test("a card that is missing, not Moosa's or not a card is refused", async () => {
	for (const found of [
		null,
		{ ...card(8, 7), senderId: "u1" },
		{
			seq: 8,
			senderId: "moosa",
			time: T,
			content: '{"type":"answer","body":"x"}',
		},
	]) {
		const d = deps({ messageAt: async () => found });
		assert.deepEqual(await confirmAction("u1", 8, d.deps), {
			type: "result",
			seq: 8,
			ok: false,
			body: CARD_GONE,
			action: null,
		});
		assert.equal(d.ran.length, 0);
	}
});

test("done, superseded and expired cards do nothing", async () => {
	const done = deps({
		messageAt: async () => card(8, 7),
		messagesAfter: async () => [result(9, 8, true)],
	});
	assert.equal(await confirmAction("u1", 8, done.deps), null);
	assert.equal(done.sent.length, 0);
	const failedBefore = deps({
		messageAt: async () => card(8, 7),
		messagesAfter: async () => [result(9, 8, false)],
	});
	assert.equal((await confirmAction("u1", 8, failedBefore.deps))?.ok, true);
	const newer = deps({
		messageAt: async () => card(8, 7),
		messagesAfter: async () => [card(12, 11)],
	});
	assert.equal((await confirmAction("u1", 8, newer.deps))?.ok, true);
	const sibling = deps({
		messageAt: async () => card(8, 7),
		messagesAfter: async () => [card(9, 7)],
	});
	assert.equal((await confirmAction("u1", 8, sibling.deps))?.ok, true);
	const old = deps({
		messageAt: async () => card(8, 7),
		now: () => new Date(Date.parse(T) + MOOSA_PROPOSAL_TTL_MS + 1),
	});
	assert.equal((await confirmAction("u1", 8, old.deps))?.body, CARD_EXPIRED);
});

test("two taps at once run once; a throw is a calm line", async () => {
	const d = deps({
		messageAt: async () => card(8, 7),
		run: async () => {
			await new Promise((r) => setTimeout(r, 20));
			d.ran.push(1);
			return { ok: true, body: "Saved." };
		},
	});
	const [a, b] = await Promise.all([
		confirmAction("u1", 8, d.deps),
		confirmAction("u1", 8, d.deps),
	]);
	assert.equal(d.ran.length, 1);
	assert.ok((a === null) !== (b === null));
	const boom = deps({
		messageAt: async () => card(8, 7),
		run: async () => {
			throw new Error("db");
		},
	});
	assert.deepEqual(await confirmAction("u1", 8, boom.deps), {
		type: "result",
		seq: 8,
		ok: false,
		body: ACT_FAILED,
		action: "purchase_context",
	});
	assert.deepEqual(boom.refreshed, []);
});

test("a failed delivery never throws", async () => {
	const d = deps({
		messageAt: async () => card(8, 7),
		deliver: async () => {
			throw new Error("down");
		},
	});
	assert.equal((await confirmAction("u1", 8, d.deps))?.ok, true);
});

test("saving context says what was saved and the day's new score", async () => {
	const saved = { ok: true as const, context: null, date: "2026-12-05" };
	const run = (over = {}) =>
		runAction("u1", proposal(), {
			saveContext: async () => saved,
			context: async () => null,
			dayAfter: async () => ({ score: 38 }) as never,
			now: () => new Date("2026-12-06T10:00:00+01:00"),
			...over,
		});
	assert.deepEqual(await run(), {
		ok: true,
		body: "Saved. Wolt · 4 890 Ft · yesterday: Planned it. Yesterday's score is now 38.",
		undo: {
			type: "purchase_context",
			transactionId: "00000000-0000-4000-8000-000000000001",
			kind: null,
			note: null,
		},
	});
	assert.equal(
		(await run({ saveContext: async () => ({ ...saved, date: "2026-12-06" }) }))
			.body,
		"Saved. Wolt · 4 890 Ft · yesterday: Planned it.",
	);
	assert.equal(
		(
			await run({
				dayAfter: async () => {
					throw new Error("x");
				},
			})
		).body,
		"Saved. Wolt · 4 890 Ft · yesterday: Planned it.",
	);
	assert.deepEqual(
		await run({
			saveContext: async () => ({ ok: false, status: 400, error: "x" }),
		}),
		{ ok: false, body: CHAT_CONTEXT_CLOSED_MESSAGE, undo: null },
	);
	assert.deepEqual(
		await run({
			saveContext: async () => ({ ok: false, status: 404, error: "x" }),
		}),
		{ ok: false, body: PURCHASE_GONE, undo: null },
	);
});

test("only a confirm is routed to the executor", () => {
	assert.deepEqual(inboxRoute('{"type":"confirm","seq":8}'), {
		to: "confirm",
		seq: 8,
	});
	for (const text of [
		"why was yesterday red?",
		'{"type":"proposal","asked":1}',
		card(8, 7).content,
		"{",
		JSON.stringify({
			type: "ask",
			text: "was this planned?",
			viewing: { screen: "today", label: "Today" },
		}),
	])
		assert.deepEqual(inboxRoute(text), { to: "ask" });
});

const G1 = "66666666-6666-4666-8666-666666666666";
const delivery = {
	id: G1,
	type: "limit",
	originalWords: "x",
	subject: "delivery",
	cap: { amount: "10000", currency: "HUF" },
	period: "week",
} as Goal;
const other = {
	...delivery,
	id: "77777777-7777-4777-8777-777777777777",
	subject: "coffee",
} as Goal;
const goalCard = (action: MoosaProposal["action"]): MoosaProposal => ({
	...proposal(),
	action,
});
const { id: _id, ...newGoal } = delivery;

test("goal actions are checked against the goals the user has", async () => {
	let added = 0;
	let removed = 0;
	const base = {
		addGoal: async () => {
			added++;
			return delivery;
		},
		removeGoal: async () => {
			removed++;
			return true;
		},
	};
	const add = goalCard({ type: "goal_add", goal: newGoal as never });
	assert.deepEqual(
		await runAction("u1", add, {
			...base,
			goals: async () => [delivery, other, delivery],
		}),
		{
			ok: false,
			body: "You already have three goals. Remove one first.",
			undo: null,
		},
	);
	assert.equal(added, 0);
	const done = await runAction("u1", add, {
		...base,
		goals: async () => [delivery, other],
	});
	assert.equal(done.ok, true);
	assert.match(
		done.body,
		/^Done\. \u201cAt most 10 000 Ft a week on food delivery\u201d is one of your goals now\.$/,
	);
	assert.equal(added, 1);
	const update = goalCard({
		type: "goal_update",
		goalId: G1,
		goal: newGoal as never,
	});
	const goals = async () => [delivery, other];
	assert.deepEqual(
		await runAction("u1", update, { goals, updateGoal: async () => null }),
		{ ok: false, body: "I can't find that goal any more.", undo: null },
	);
	assert.equal(
		(await runAction("u1", update, { goals, updateGoal: async () => delivery }))
			.body,
		"Done. Your goal now reads: At most 10 000 Ft a week on food delivery.",
	);
	const remove = goalCard({ type: "goal_remove", goalId: G1 });
	assert.deepEqual(
		await runAction("u1", remove, { ...base, goals: async () => [delivery] }),
		{ ok: false, body: ASK_ONLY_GOAL, undo: null },
	);
	assert.equal(removed, 0);
	assert.deepEqual(
		await runAction("u1", remove, {
			...base,
			goals: async () => [delivery, other],
		}),
		{
			ok: true,
			body: "Removed \u201cAt most 10 000 Ft a week on food delivery\u201d.",
			undo: { type: "goal_add", id: G1, goal: newGoal },
		},
	);
	assert.equal(removed, 1);
});

const patternCard = (verdict: "yes" | "tweak" | "fine"): MoosaProposal => ({
	...proposal(),
	title: "Fast food on long Tuesdays",
	action: {
		type: "pattern_answer",
		patternId: "99999999-9999-4999-8999-999999999999",
		verdict,
	},
});
const swapDraft = {
	type: "swap",
	originalWords: "x",
	situation: "long Tuesdays",
	avoid: "fast_food",
	prefer: "groceries",
} as never;
const patterns = async () => [
	{ id: "99999999-9999-4999-8999-999999999999", verdict: "none" as const },
];
const takeBack = {
	type: "pattern_answer",
	patternId: "99999999-9999-4999-8999-999999999999",
	verdict: "none",
	restore: true,
};

test("the verdict line names the pattern from its data, whatever the card title says", async () => {
	const out = await runAction(
		"u1",
		{ ...patternCard("fine"), title: "A totally different title" },
		{
			patterns,
			verdict: async () => ({
				draft: null,
				what: "food delivery on long Tuesdays",
			}),
		},
	);
	assert.deepEqual(out, {
		ok: true,
		body: "Got it. I won't bring up food delivery on long Tuesdays again. It now counts as a treat on purpose in your score, up to any limit you've set for it.",
		undo: takeBack,
	});
});

test("a pattern answer saves the verdict and offers the goal", async () => {
	assert.deepEqual(
		await runAction("u1", patternCard("fine"), {
			patterns,
			verdict: async () => ({
				draft: null,
				what: "fast food on long Tuesdays",
			}),
		}),
		{
			ok: true,
			body: "Got it. I won't bring up fast food on long Tuesdays again. It now counts as a treat on purpose in your score, up to any limit you've set for it.",
			undo: takeBack,
		},
	);
	// #197: the line comes from the pattern's data, never the card title.
	assert.match(
		(
			await runAction(
				"u1",
				{ ...patternCard("fine"), title: "Something else" },
				{ patterns, verdict: async () => ({ draft: null }) },
			)
		).body,
		/^Got it\. I won't bring up this one again\./,
	);
	const verdict = async () => ({ draft: swapDraft });
	const offered = await runAction("u1", patternCard("yes"), {
		verdict,
		goals: async () => [delivery, other],
	});
	assert.equal(offered.ok, true);
	assert.equal(offered.body, "Noted.");
	assert.equal(offered.followUps?.length, 1);
	assert.equal(offered.followUps?.[0]?.action.type, "goal_add");
	assert.deepEqual(
		await runAction("u1", patternCard("tweak"), {
			verdict,
			goals: async () => [delivery, other, delivery],
		}),
		{ ok: true, body: `Noted. ${ASK_GOALS_FULL}`, undo: null },
	);
	assert.deepEqual(
		await runAction("u1", patternCard("yes"), { verdict: async () => null }),
		{ ok: false, body: "I can't find that pattern any more.", undo: null },
	);
});

test("cards that follow a result are sent after it with the same asked", async () => {
	const next = { ...proposal(), body: "Add this goal?" };
	const { type: _t, asked: _a, ...rest } = next;
	const noted: Ran = { ok: true, body: "Noted.", followUps: [rest] };
	const d = deps({
		messageAt: async () => card(8, 7),
		run: async () => noted,
	});
	await confirmAction("u1", 8, d.deps);
	assert.equal(d.sent.length, 2);
	assert.equal(JSON.parse(d.sent[0] ?? "").type, "result");
	assert.deepEqual(JSON.parse(d.sent[1] ?? ""), {
		type: "proposal",
		asked: 7,
		...rest,
	});
});

// #236: a drafted goal edited on the card before confirming.
const limitDraft = {
	type: "limit" as const,
	originalWords: "spend less on delivery",
	subject: "delivery",
	cap: { amount: "10000", currency: "HUF" },
	period: "week" as const,
};
const goalProposal = (action: MoosaProposal["action"]) => ({
	seq: 8,
	senderId: "moosa",
	time: T,
	content: JSON.stringify({ ...proposal(), confirm: "Add it", action }),
});
function goalDeps(action: MoosaProposal["action"]) {
	const cards: MoosaProposal[] = [];
	const d = deps({
		messageAt: async () => goalProposal(action),
		run: async (_u, c) => {
			cards.push(c);
			return runAction("u1", c, {
				goals: async () => [],
				addGoal: async () => delivery,
				updateGoal: async () => delivery,
			});
		},
	});
	return { ...d, cards };
}

test("an edited new goal is saved instead of the draft and named in the result", async () => {
	const d = goalDeps({ type: "goal_add", goal: limitDraft });
	const edited = {
		...limitDraft,
		originalWords: "  delivery only on Fridays ",
		cap: { amount: "6000", currency: "HUF" },
		period: "month",
	};
	const r = await confirmAction("u1", 8, d.deps, edited);
	assert.deepEqual(d.cards[0]?.action, {
		type: "goal_add",
		goal: {
			...limitDraft,
			originalWords: "delivery only on Fridays",
			cap: { amount: "6000", currency: "HUF" },
			period: "month",
		},
	});
	assert.equal(r?.ok, true);
	assert.equal(
		r?.body,
		"Done. \u201cAt most 6 000 Ft a month on food delivery\u201d is one of your goals now.",
	);
	assert.deepEqual(d.refreshed, ["u1"]);
});

test("an edited change keeps the user's words when the title is left empty", async () => {
	const d = goalDeps({ type: "goal_update", goalId: G1, goal: limitDraft });
	const r = await confirmAction("u1", 8, d.deps, {
		...limitDraft,
		originalWords: "   ",
		subject: " coffee ",
	});
	const action = d.cards[0]?.action;
	assert.equal(action?.type, "goal_update");
	assert.deepEqual(action?.type === "goal_update" && action.goal, {
		...limitDraft,
		subject: "coffee",
	});
	assert.equal(action?.type === "goal_update" && action.goalId, G1);
	assert.equal(
		r?.body,
		"Done. Your goal now reads: At most 10 000 Ft a week on coffee.",
	);
});

test("an edit that can't be saved is refused calmly and saves nothing", async () => {
	const saving = {
		type: "save_toward" as const,
		originalWords: "a trip",
		target: { amount: "200000", currency: "HUF" },
		by: "2027-06-01",
	};
	const bad: [MoosaProposal["action"], unknown][] = [
		[
			{ type: "goal_add", goal: limitDraft },
			{ ...limitDraft, subject: " " },
		],
		[
			{ type: "goal_add", goal: limitDraft },
			{ ...limitDraft, cap: { amount: "0", currency: "HUF" } },
		],
		[
			{ type: "goal_add", goal: limitDraft },
			{ ...limitDraft, cap: { amount: "5000", currency: "EUR" } },
		],
		[{ type: "goal_add", goal: limitDraft }, { ...saving }],
		[{ type: "goal_add", goal: limitDraft }, "less delivery"],
		[{ type: "goal_add", goal: limitDraft }, null],
		[
			{ type: "goal_add", goal: saving },
			{ ...saving, by: "2026-12-05" },
		],
		[
			{ type: "goal_add", goal: saving },
			{ ...saving, by: "soon" },
		],
		[
			{ type: "goal_update", goalId: G1, goal: limitDraft },
			{ ...limitDraft, subject: "x".repeat(81) },
		],
	];
	for (const [action, goal] of bad) {
		const d = goalDeps(action);
		const r = await confirmAction("u1", 8, d.deps, goal);
		assert.deepEqual(r, {
			type: "result",
			seq: 8,
			ok: false,
			body: EDIT_INVALID,
			action: action.type,
		});
		assert.equal(d.cards.length, 0);
		assert.deepEqual(d.refreshed, []);
	}
});

test("a goal sent with any other card is ignored", async () => {
	const d = deps({ messageAt: async () => card(8, 7) });
	const seen: MoosaProposal[] = [];
	d.deps.run = async (_u, c) => {
		seen.push(c);
		return { ok: true, body: "Saved." };
	};
	const r = await confirmAction("u1", 8, d.deps, limitDraft);
	assert.equal(r?.ok, true);
	assert.deepEqual(seen[0], proposal(7));
	const remove = goalDeps({ type: "goal_remove", goalId: G1 });
	await confirmAction("u1", 8, remove.deps, limitDraft);
	assert.deepEqual(remove.cards[0]?.action, {
		type: "goal_remove",
		goalId: G1,
	});
});

test("a plain confirm still saves the draft as Moosa wrote it", async () => {
	const d = goalDeps({ type: "goal_add", goal: limitDraft });
	const r = await confirmAction("u1", 8, d.deps);
	assert.deepEqual(d.cards[0]?.action, { type: "goal_add", goal: limitDraft });
	assert.equal(
		r?.body,
		"Done. \u201cAt most 10 000 Ft a week on food delivery\u201d is one of your goals now.",
	);
});

test("the edited goal travels from the inbox message to the executor", () => {
	assert.deepEqual(
		inboxRoute(JSON.stringify({ type: "confirm", seq: 8, goal: limitDraft })),
		{ to: "confirm", seq: 8, goal: limitDraft },
	);
	assert.deepEqual(
		inboxRoute('{"type":"confirm","seq":8,"goal":{"type":"x"}}'),
		{ to: "confirm", seq: 8, goal: { type: "x" } },
	);
	assert.equal(
		editedGoal(limitDraft, limitDraft, "2026-12-05")?.subject,
		"delivery",
	);
});

const TX = "00000000-0000-4000-8000-000000000001";
const BUDGET: MoosaAction = {
	type: "budget_set",
	amount: 300000,
	currency: "HUF",
};
const UNBUDGET: MoosaAction = {
	type: "budget_set",
	amount: null,
	currency: "HUF",
};
const STATE = { amount: "300000", currency: "HUF" };
const target = (over: Record<string, unknown> = {}) => ({
	seq: 13,
	senderId: "moosa",
	time: T,
	content: JSON.stringify({
		type: "result",
		seq: 12,
		ok: true,
		body: "Done.",
		action: "budget_set",
		undo: UNBUDGET,
		stamp: stampOf(STATE),
		...over,
	}),
});
const said = (seq: number, content: unknown) => ({
	seq,
	senderId: "moosa",
	time: T,
	content: JSON.stringify(content),
});

test("a do and an undo are routed to their handlers", () => {
	assert.deepEqual(inboxRoute(JSON.stringify({ type: "do", action: BUDGET })), {
		to: "do",
		action: BUDGET,
	});
	assert.deepEqual(inboxRoute('{"type":"undo","seq":13}'), {
		to: "undo",
		seq: 13,
	});
	assert.deepEqual(inboxRoute('{"type":"do","action":{"type":"x"}}'), {
		to: "ask",
	});
});

test("a do message runs the action and its result carries undo and stamp", async () => {
	const { type: _t, asked: _a, ...next } = proposal();
	const d = deps({
		apply: async () => ({
			ok: true,
			body: "Done.",
			undo: { type: "budget_set", amount: null, currency: "HUF" },
			followUps: [next],
		}),
		state: async () => null,
	});
	const sent = await doAction("u1", BUDGET, 12, d.deps);
	assert.equal(sent?.seq, 12);
	assert.equal(sent?.undo?.type, "budget_set");
	assert.equal(sent?.stamp, stampOf(null));
	assert.deepEqual(JSON.parse(d.sent[0] ?? ""), sent);
	assert.equal(JSON.parse(d.sent[1] ?? "").asked, 12);
	assert.deepEqual(d.refreshed, ["u1"]);
});

test("a do delivered twice, or twice at once, applies once", async () => {
	const twice = deps({
		messagesAfter: async () => [
			said(13, { type: "result", seq: 12, ok: false, body: "x", action: null }),
		],
	});
	assert.equal(await doAction("u1", BUDGET, 12, twice.deps), null);
	assert.equal(twice.applied.length, 0);
	const d = deps({
		apply: async () => {
			await new Promise((r) => setTimeout(r, 20));
			d.applied.push(BUDGET);
			return { ok: true, body: "Done.", undo: null };
		},
	});
	const [a, b] = await Promise.all([
		doAction("u1", BUDGET, 12, d.deps),
		doAction("u1", BUDGET, 12, d.deps),
	]);
	assert.equal(d.applied.length, 1);
	assert.ok((a === null) !== (b === null));
});

test("undo runs the stored inverse once", async () => {
	const d = deps({
		messageAt: async () => target(),
		state: async () => STATE,
		apply: async (_u, action) => {
			d.applied.push(action);
			return { ok: true, body: "Done.", undo: BUDGET };
		},
	});
	const first = await undoAction("u1", 13, 14, d.deps);
	assert.equal(first?.ok, true);
	assert.equal(first?.seq, 14);
	assert.equal(first?.undid, 13);
	assert.equal(first?.action, "budget_set");
	assert.deepEqual(first?.undo, BUDGET);
	assert.equal(first?.stamp, stampOf(STATE));
	assert.deepEqual(d.applied, [UNBUDGET]);
	assert.deepEqual(d.refreshed, ["u1"]);
	const again = deps({
		messageAt: async () => target(),
		messagesAfter: async () => [said(15, first)],
		state: async () => STATE,
	});
	const second = await undoAction("u1", 13, 16, again.deps);
	assert.equal(second?.ok, false);
	assert.equal(second?.body, UNDO_DONE);
	assert.equal(second?.undid, undefined);
	assert.equal(again.applied.length, 0);
	const retry = deps({
		messageAt: async () => target(),
		messagesAfter: async () => [
			said(15, {
				type: "result",
				seq: 14,
				ok: false,
				body: UNDO_CHANGED,
				action: "budget_set",
			}),
		],
		state: async () => STATE,
	});
	assert.equal((await undoAction("u1", 13, 16, retry.deps))?.undid, 13);
	assert.deepEqual(retry.applied, [UNBUDGET]);
});

test("undo is refused when the state changed, is too old, or the target is not Moosa's ok result", async () => {
	const refused = async (over: Over, body: string) => {
		const d = deps({ state: async () => STATE, ...over });
		const r = await undoAction("u1", 13, 14, d.deps);
		assert.equal(r?.ok, false);
		assert.equal(r?.body, body);
		assert.equal(r?.seq, 14);
		assert.equal(r?.undid, undefined);
		assert.equal(d.applied.length, 0);
		assert.deepEqual(d.refreshed, []);
	};
	await refused(
		{
			messageAt: async () => target(),
			state: async () => ({ amount: "250000", currency: "HUF" }),
		},
		UNDO_CHANGED,
	);
	await refused(
		{
			messageAt: async () => target(),
			now: () => new Date(Date.parse(T) + MOOSA_PROPOSAL_TTL_MS + 1),
		},
		UNDO_EXPIRED,
	);
	for (const found of [
		null,
		{ ...target(), senderId: "u1" },
		target({ ok: false }),
		target({ undo: null }),
		target({ undo: undefined }),
		card(13, 7),
	])
		await refused({ messageAt: async () => found }, UNDO_GONE);
});

test("two payment cards from two questions both confirm; a newer goal card still closes an older goal card", async () => {
	const at = (seq: number, asked: number, action: MoosaAction) =>
		said(seq, { ...proposal(asked), action });
	const run = (cards: ReturnType<typeof at>[]) =>
		deps({
			messageAt: async (_u, s) => cards.find((c) => c.seq === s) ?? null,
			messagesAfter: async (_u, s) => cards.filter((c) => c.seq > s),
		});
	const payments = run([
		at(6, 5, { type: "payment_set", side: "out", id: TX, category: "food" }),
		at(10, 9, {
			type: "split",
			transactionId: TX,
			moneyInId: null,
			amount: "1000",
		}),
	]);
	assert.equal((await confirmAction("u1", 6, payments.deps))?.ok, true);
	assert.equal((await confirmAction("u1", 10, payments.deps))?.ok, true);
	assert.equal(payments.ran.length, 2);
	const goals = run([
		at(6, 5, { type: "goal_add", goal: limitDraft }),
		at(10, 9, { type: "goal_update", goalId: G1, goal: limitDraft }),
	]);
	assert.equal(
		(await confirmAction("u1", 6, goals.deps))?.body,
		CARD_SUPERSEDED,
	);
	assert.equal((await confirmAction("u1", 10, goals.deps))?.ok, true);
});

test("a do for a payment that is gone answers and changes nothing", async () => {
	const d = deps({
		apply: async () => ({ ok: false, body: PURCHASE_GONE, undo: null }),
	});
	const r = await doAction(
		"u1",
		{ type: "payment_set", side: "out", id: TX, category: "food" },
		20,
		d.deps,
	);
	assert.deepEqual(r, {
		type: "result",
		seq: 20,
		ok: false,
		body: PURCHASE_GONE,
		action: "payment_set",
	});
	assert.deepEqual(d.refreshed, []);
});

test("an undo delivered twice, or twice at once, applies once", async () => {
	const twice = deps({
		messageAt: async () => target(),
		messagesAfter: async () => [
			said(15, {
				type: "result",
				seq: 14,
				ok: true,
				body: "Done.",
				action: "budget_set",
				undid: 13,
			}),
		],
		state: async () => STATE,
	});
	assert.equal(await undoAction("u1", 13, 14, twice.deps), null);
	assert.equal(twice.applied.length, 0);
	const d = deps({
		messageAt: async () => target(),
		state: async () => STATE,
		apply: async (_u, action) => {
			await new Promise((r) => setTimeout(r, 20));
			d.applied.push(action);
			return { ok: true, body: "Done.", undo: null };
		},
	});
	const [a, b] = await Promise.all([
		undoAction("u1", 13, 14, d.deps),
		undoAction("u1", 13, 15, d.deps),
	]);
	assert.equal(d.applied.length, 1);
	assert.ok((a === null) !== (b === null));
});

test("a card with undoes goes through the undo checks", async () => {
	const undoCard = said(20, {
		...proposal(19),
		confirm: "Undo",
		action: UNBUDGET,
		undoes: 13,
	});
	const messageAt = async (_u: string, s: number) =>
		s === 13 ? target() : s === 20 ? undoCard : null;
	const changed = deps({
		messageAt,
		state: async () => ({ amount: "250000", currency: "HUF" }),
	});
	const refused = await confirmAction("u1", 20, changed.deps);
	assert.equal(refused?.ok, false);
	assert.equal(refused?.body, UNDO_CHANGED);
	assert.equal(changed.applied.length + changed.ran.length, 0);
	const same = deps({ messageAt, state: async () => STATE });
	const r = await confirmAction("u1", 20, same.deps);
	assert.equal(r?.ok, true);
	assert.equal(r?.seq, 20);
	assert.equal(r?.undid, 13);
	assert.deepEqual(same.applied, [UNBUDGET]);
	assert.equal(same.ran.length, 0);
});
