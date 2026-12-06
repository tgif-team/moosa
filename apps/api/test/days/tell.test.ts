import assert from "node:assert/strict";
import { test } from "node:test";
import { tellDayResponseSchema } from "@moosa/shared";
import { maskNames } from "../../src/lib/days/people";
import {
	KEPT_REPLY,
	minutesOf,
	type TellDeps,
	tellDay,
	validDrafts,
} from "../../src/lib/days/tell";
import type { StructuredClient } from "../../src/lib/llm-seam";

const ID = "00000000-0000-4000-8000-000000000001";

/** A model that answers `reply` and records what it was given. */
function scripted(reply: unknown) {
	const seen: Record<string, unknown>[] = [];
	const client = (async (opts: { input: Record<string, unknown> }) => {
		seen.push(opts.input);
		return reply;
	}) as unknown as StructuredClient;
	return { seen, client };
}

const deps = (over: Partial<TellDeps> = {}): Partial<TellDeps> => ({
	save: async () => ID,
	names: async () => ["Kovács Anna", "BALOGH PETER"],
	currency: async () => "HUF",
	...over,
});

const body = {
	date: "2026-12-05",
	words:
		"Gym 7:00-8:00 with Anna, then a shake for 1500 Ft, Kovács Anna paid lunch",
};

test("valid drafts from the model come back, with its reply", async () => {
	const { client } = scripted({
		reply: "A strong start to the day.",
		drafts: [
			{
				type: "event",
				title: "Gym",
				start: "7:00",
				end: "08:00",
				amount: null,
			},
			{
				type: "purchase",
				title: "Shake",
				start: null,
				end: null,
				amount: 1500,
			},
		],
	});
	const res = await tellDay(
		"u",
		body,
		deps({ seam: { client, isLive: () => true } }),
	);
	tellDayResponseSchema.parse(res);
	assert.equal(res.id, ID);
	assert.equal(res.reply, "A strong start to the day.");
	assert.deepEqual(res.drafts, [
		{ type: "event", title: "Gym", startMin: 420, endMin: 480 },
		{ type: "purchase", what: "Shake", amount: 1500, atMin: null },
	]);
});

test("people's names never reach the model input", async () => {
	const { seen, client } = scripted({ reply: "Nice day.", drafts: [] });
	await tellDay("u", body, deps({ seam: { client, isLive: () => true } }));
	const sent = JSON.stringify(seen);
	assert.ok(!/anna|kov[aá]cs/i.test(sent), sent);
	assert.match(sent, /with someone/);
	assert.match(sent, /someone paid lunch/);
	assert.match(sent, /1500 Ft/);
});

test("names not read: kept, nothing sent", async () => {
	const { seen, client } = scripted({ reply: "x", drafts: [] });
	const res = await tellDay(
		"u",
		body,
		deps({
			names: async () => {
				throw new Error("db down");
			},
			seam: { client, isLive: () => true },
		}),
	);
	assert.equal(seen.length, 0);
	assert.deepEqual(res, { id: ID, drafts: [], reply: KEPT_REPLY });
});

test("no model: the sentence is kept, no drafts, the plain reply", async () => {
	let saved: unknown;
	const { seen, client } = scripted({ reply: "x", drafts: [] });
	const res = await tellDay(
		"u",
		body,
		deps({
			save: async (...args) => {
				saved = args;
				return ID;
			},
			seam: { client, isLive: () => false },
		}),
	);
	assert.deepEqual(saved, ["u", body.date, body.words]);
	assert.equal(seen.length, 0);
	assert.deepEqual(res, { id: ID, drafts: [], reply: KEPT_REPLY });
});

test("model fell back (null): plain reply, never as if the model wrote it", async () => {
	const client = (async (o: { fallback: unknown }) =>
		o.fallback) as unknown as StructuredClient;
	const res = await tellDay(
		"u",
		body,
		deps({ seam: { client, isLive: () => true } }),
	);
	assert.equal(res.reply, KEPT_REPLY);
	assert.deepEqual(res.drafts, []);
});

test("invalid drafts are dropped: no price, zero, bad times, more than 6", () => {
	const ev = (start: string | null, end: string | null) => ({
		type: "event" as const,
		title: "Class",
		start,
		end,
		amount: null,
	});
	const buy = (amount: number | null, start: string | null = null) => ({
		type: "purchase" as const,
		title: "Coffee",
		start,
		end: null,
		amount,
	});
	assert.deepEqual(validDrafts([buy(null), buy(0), buy(-5)]), []);
	assert.deepEqual(validDrafts([ev("25:00", null), ev(null, "9:00")]), []);
	assert.deepEqual(validDrafts([ev("22:00", "1:00")]), [
		{ type: "event", title: "Class", startMin: 1320, endMin: 1500 },
	]);
	assert.deepEqual(validDrafts([buy(899.6, "9:15")]), [
		{ type: "purchase", what: "Coffee", amount: 900, atMin: 555 },
	]);
	assert.deepEqual(validDrafts([buy(900, "9:61")]), []);
	assert.deepEqual(validDrafts([{ ...ev("8:00", "9:00"), title: "  " }]), []);
	assert.equal(
		validDrafts(Array.from({ length: 9 }, () => buy(100))).length,
		6,
	);
});

test("a reply that breaks the rules is replaced, the drafts stay", async () => {
	for (const reply of [
		"Great job!",
		"That was a bad idea.",
		"You spent 9999 Ft.",
	]) {
		const { client } = scripted({
			reply,
			drafts: [
				{
					type: "purchase",
					title: "Shake",
					start: null,
					end: null,
					amount: 1500,
				},
			],
		});
		const res = await tellDay(
			"u",
			body,
			deps({ seam: { client, isLive: () => true } }),
		);
		assert.equal(res.drafts.length, 1, reply);
		assert.equal(res.reply, "Kept. Here is what Moosa read from it.", reply);
	}
});

test("minutesOf and maskNames", () => {
	assert.equal(minutesOf("7:30"), 450);
	assert.equal(minutesOf("07.05"), 425);
	assert.equal(minutesOf("noon"), null);
	assert.equal(
		maskNames("Lunch with Annával and Peter, then Bob", [
			"Kovács Anna",
			"Balogh Péter",
		]),
		"Lunch with someone and someone, then Bob",
	);
	assert.equal(maskNames("Kovacs Anna came", ["Kovács Anna"]), "someone came");
	assert.equal(maskNames("Gym", []), "Gym");
});
