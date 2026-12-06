import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import type { TeachAsk } from "@moosa/shared";
import type { StructuredClient } from "../src/lib/llm-seam";

process.env.DATABASE_URL ??=
	"postgres://postgres:postgres@localhost:5433/moosa";
const { db, eq, moneyQuestions, sql, user } = await import("@moosa/db");
const { writeAskQuestions } = await import("../src/lib/categorise/questions");

const online = await db.execute(sql`select 1`).then(
	() => true,
	() => false,
);
const skip = online ? false : "local database not running (pnpm db:up)";

const ME = `test-questions-${randomUUID()}`;

before(async () => {
	if (!online) return;
	await db
		.insert(user)
		.values({ id: ME, name: "Questions test", email: `${ME}@example.test` });
});

after(async () => {
	if (online) await db.delete(user).where(eq(user.id, ME));
	await (db.$client as { end: () => Promise<void> }).end();
});

const ask = (over: Partial<TeachAsk>): TeachAsk => ({
	key: "k",
	direction: "out",
	name: "X",
	count: 1,
	total: { amount: "140000.00", currency: "HUF" },
	lastAt: "2026-12-04T10:00:00.000Z",
	guess: null,
	subject: "shop",
	options: [],
	more: [],
	saved: null,
	hint: null,
	question: null,
	...over,
});

const person = ask({
	key: "kovacs anna",
	name: "Kovács Anna",
	subject: "person",
	count: 2,
	guess: { id: "rent", reason: "Same amount every month" },
});
const shop = ask({
	key: "oddshop",
	name: "ODDSHOP",
	total: { amount: "4500.00", currency: "HUF" },
});

type Item = { id: string; question: string };

const fake = (answer: (ids: string[]) => Item[]) => {
	const inputs: Record<string, unknown>[] = [];
	const client = (async (opts: { input: Record<string, unknown> }) => {
		inputs.push(opts.input);
		const ids = (opts.input.items as { id: string }[]).map((i) => i.id);
		return { items: answer(ids) };
	}) as unknown as StructuredClient;
	return { inputs, client };
};

const on = { isLive: () => true, aiOn: async () => true };

test("writes one question per ask without the person's name, then reuses it", {
	skip,
}, async () => {
	const { inputs, client } = fake((ids) =>
		ids.map((id) => ({
			id,
			question: id.startsWith("out|kovacs")
				? "You sent this person 140 000 Ft twice. Rent, your half of something, or a loan?"
				: "What kind of shop is ODDSHOP: groceries, a gift, or something else?",
		})),
	);
	const out = await writeAskQuestions(ME, [person, shop], { ...on, client });
	assert.equal(inputs.length, 1);
	const sent = JSON.stringify(inputs[0]);
	assert.equal(sent.includes("Kovács"), false);
	assert.equal(sent.includes("Anna"), false);
	const items = inputs[0]?.items as Record<string, unknown>[];
	assert.deepEqual(items[0], {
		id: "out|kovacs anna",
		subject: "a person",
		direction: "paid",
		count: 2,
		total: "140 000 Ft",
		last: "2026-12-04",
		guess: "Rent or bills",
	});
	assert.equal(items[1]?.subject, "a shop called ODDSHOP");
	assert.equal(items[1]?.guess, null);
	assert.match(out.get("out|kovacs anna") ?? "", /Rent, your half/);
	assert.match(out.get("out|oddshop") ?? "", /ODDSHOP/);
	const rows = await db.query.moneyQuestions.findMany({
		where: (q, { eq }) => eq(q.userId, ME),
	});
	assert.deepEqual(rows.map((r) => [r.id, r.status]).sort(), [
		["ask:out|kovacs anna|2", "open"],
		["ask:out|oddshop|1", "open"],
	]);

	const again = fake(() => []);
	const cached = await writeAskQuestions(ME, [person, shop], {
		...on,
		client: again.client,
	});
	assert.equal(again.inputs.length, 0);
	assert.equal(cached.size, 2);
	assert.equal(cached.get("out|oddshop"), out.get("out|oddshop"));
});

test("AI off sends nothing and returns no questions", { skip }, async () => {
	const { inputs, client } = fake(() => []);
	const out = await writeAskQuestions(ME, [ask({ key: "off" })], {
		client,
		isLive: () => true,
		aiOn: async () => false,
	});
	assert.equal(out.size, 0);
	assert.equal(inputs.length, 0);
});

test("long, empty or number-filled questions are dropped", {
	skip,
}, async () => {
	const { client } = fake(() => [
		{ id: "out|long", question: "x".repeat(200) },
		{ id: "out|empty", question: "  " },
		{ id: "out|digits", question: "Was 140000 Ft rent or a loan?" },
		{ id: "in|ok", question: "Was this a refund or someone paying you back?" },
	]);
	const out = await writeAskQuestions(
		ME,
		[
			ask({ key: "long" }),
			ask({ key: "empty" }),
			ask({ key: "digits" }),
			ask({ key: "ok", direction: "in" }),
		],
		{ ...on, client },
	);
	assert.deepEqual([...out.keys()], ["in|ok"]);
	const stored = await db
		.select()
		.from(moneyQuestions)
		.where(eq(moneyQuestions.userId, ME));
	assert.equal(
		stored.some((r) => r.id.startsWith("ask:out|long")),
		false,
	);
});
